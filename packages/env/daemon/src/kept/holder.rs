//! `pi-env hold <folder> <id>`: the holder of a kept terminal, a process of its own that outlives the daemon's
//! connection. The daemon starts it in a session of its own with the `pty` request on stdin. It starts the program in a
//! pseudo-terminal as `pty` does, reports `{ pid }` or `{ error }` as one line on stdout, and then keeps the last 4 MiB
//! of output at absolute offsets and serves the daemon's attachments on its Unix socket, until the terminal is closed
//! or a day after the program ended.

use super::PROTOCOL;
use super::place;
use crate::errors::Failure;
use crate::exec::{Ending, Groups, Message, Registered, register, start_waiter};
use crate::frame::{self, ERROR, EVENT, Frame, RESULT};
use crate::pty::{PtyRequest, unix as terminal};
use serde_json::{Value, json};
use std::collections::VecDeque;
use std::fs::File;
use std::io::{self, BufReader, BufWriter, Read, Write};
use std::net::Shutdown;
use std::os::fd::AsRawFd;
use std::os::unix::fs::{MetadataExt, PermissionsExt};
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Condvar, Mutex};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

/// Output kept for replay.
const RING_BYTES: usize = 4 * 1024 * 1024;
/// A holder whose program ended exits this long after the end unless it was closed before.
const ENDED_LIFETIME: Duration = Duration::from_secs(24 * 60 * 60);
/// After the program exits, output still arriving is collected until this much silence, as for `pty`.
const EXIT_GRACE: Duration = Duration::from_millis(100);
/// How often the holder checks that its socket is still in place, to recreate it after a cleaner removed it.
const CHECK_INTERVAL: Duration = Duration::from_secs(5);
/// Largest output event an attachment sends.
const CHUNK: usize = 256 * 1024;
/// How long `close` waits for the program to end after it was killed.
const KILL_LIMIT: Duration = Duration::from_secs(10);
/// How long `close` waits for attachments to send the output through the end.
const DRAIN_LIMIT: Duration = Duration::from_secs(5);

/// The last `RING_BYTES` of output and the absolute offset of its first byte.
#[derive(Default)]
struct Ring {
    start: u64,
    bytes: VecDeque<u8>,
}

impl Ring {
    fn end(&self) -> u64 {
        self.start + self.bytes.len() as u64
    }

    fn push(&mut self, data: &[u8]) {
        self.bytes.extend(data);
        let excess = self.bytes.len().saturating_sub(RING_BYTES);
        if excess > 0 {
            self.bytes.drain(..excess);
            self.start += excess as u64;
        }
    }

    /// Up to `CHUNK` bytes from `offset`, which is within the ring.
    fn read(&self, offset: u64) -> Vec<u8> {
        let from = (offset - self.start) as usize;
        let to = (from + CHUNK).min(self.bytes.len());
        let (front, back) = self.bytes.as_slices();
        let mut chunk = Vec::with_capacity(to - from);
        if from < front.len() {
            chunk.extend_from_slice(&front[from..to.min(front.len())]);
        }
        if to > front.len() {
            chunk.extend_from_slice(&back[from.saturating_sub(front.len())..to - front.len()]);
        }
        chunk
    }
}

/// Replay needs neither a PTY nor a thread waiting for input.
enum Program {
    Running {
        master: Arc<File>,
        input: Sender<Vec<u8>>,
    },
    Ended(i64),
}

impl Program {
    fn exit(&self) -> Option<i64> {
        match self {
            Self::Running { .. } => None,
            Self::Ended(code) => Some(*code),
        }
    }
}

struct State {
    ring: Ring,
    cols: u16,
    rows: u16,
    program: Program,
    /// Attachments still sending output.
    sending: usize,
    closing: bool,
}

struct Holder {
    folder: PathBuf,
    id: String,
    scope: String,
    tag: Value,
    pid: u32,
    started_at: u64,
    /// Stops the reader and writer once the end is recorded.
    stop: Arc<AtomicBool>,
    groups: Groups,
    registered: Registered,
    state: Mutex<State>,
    /// Signalled when output arrives, the program ends, an attachment detaches or stops sending.
    changed: Condvar,
}

/// Run the holder; returns the process's exit status.
pub fn main(args: &[String]) -> i32 {
    let (Some(folder), Some(id)) = (args.first(), args.get(1)) else {
        eprintln!("usage: pi-env hold <folder> <id> (started by pi-env serve)");
        return 2;
    };
    if !place::valid_id(id) {
        return 2;
    }
    let mut request = Vec::new();
    let _ = io::stdin().read_to_end(&mut request);
    // SAFETY: plain signal disposition; the program's own start resets it. Without a terminal of its own the holder gets
    // no hangup anyway; this keeps one sent to it by mistake from ending every kept program.
    unsafe {
        libc::signal(libc::SIGHUP, libc::SIG_IGN);
    }
    let started = start(PathBuf::from(folder), id, &request);
    let report = match &started {
        Ok((holder, _)) => json!({ "pid": holder.pid }),
        Err(failure) => json!({ "error": failure.to_json() }),
    };
    let mut stdout = io::stdout();
    let _ = writeln!(stdout, "{report}");
    let _ = stdout.flush();
    let Ok((holder, messages)) = started else {
        return 1;
    };
    // The daemon's pipes are no business of the holder's: a connection over SSH must close when the daemon exits.
    detach_stdio();
    collect(&holder, messages);
    linger(&holder)
}

/// Bind the socket, start the program and the threads that serve it, and write the metadata.
fn start(
    folder: PathBuf,
    id: &str,
    request: &[u8],
) -> Result<(Arc<Holder>, Receiver<Message>), Failure> {
    let json: Value = serde_json::from_slice(request)
        .map_err(|error| Failure::new("EINVAL", format!("invalid request: {error}")))?;
    let scope = json["keep"]["scope"]
        .as_str()
        .ok_or_else(|| Failure::new("EINVAL", "keep needs scope"))?
        .to_string();
    let pty = PtyRequest::from_json(&json)?;
    if !std::path::Path::new(&pty.cwd).exists() {
        return Err(Failure::new(
            "spawn_error",
            format!("Working directory does not exist: {}", pty.cwd),
        ));
    }
    let listener = listen(&folder, id, &scope)?;
    let fail = |error: io::Error| {
        place::remove(&folder, id);
        Failure::new("spawn_error", error.to_string())
    };
    let (master, child) = terminal::spawn(&pty).map_err(fail)?;
    let master = Arc::new(master);
    let pid = child.id();
    let groups: Groups = Arc::new(Mutex::new(Default::default()));
    let registered = register(&groups, pid);
    let (input, inputs) = mpsc::channel::<Vec<u8>>();
    // The holder always reads, so a slow attachment never slows the program; it skips ahead instead.
    let stop = Arc::new(AtomicBool::new(false));
    let holder = Arc::new(Holder {
        folder: folder.clone(),
        id: id.to_string(),
        scope,
        tag: json["keep"]["tag"].clone(),
        pid,
        started_at: SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|elapsed| elapsed.as_millis() as u64)
            .unwrap_or(0),
        stop: stop.clone(),
        groups: groups.clone(),
        registered,
        state: Mutex::new(State {
            ring: Ring::default(),
            cols: pty.cols,
            rows: pty.rows,
            program: Program::Running {
                master: master.clone(),
                input,
            },
            sending: 0,
            closing: false,
        }),
        changed: Condvar::new(),
    });
    // A thread that cannot start fails the start; the program is killed and reaped.
    let abandon = |mut child: std::process::Child, error: io::Error| {
        registered.kill(&groups);
        registered.forget(&groups);
        let _ = child.wait();
        fail(error)
    };
    let (sender, messages) = mpsc::channel();
    let started = {
        let master = master.clone();
        let sender = sender.clone();
        thread::Builder::new().spawn(move || {
            terminal::read(&master, &stop, |bytes| {
                sender.send(Message::Data(0, bytes.to_vec())).is_ok()
            });
            let _ = sender.send(Message::Eof(0));
        })
    };
    if let Err(error) = started {
        return Err(abandon(child, error));
    }
    let stop = holder.stop.clone();
    let started = thread::Builder::new().spawn(move || {
        for bytes in inputs {
            if !terminal::write_all(&master, &bytes, &stop) {
                return;
            }
        }
    });
    if let Err(error) = started {
        return Err(abandon(child, error));
    }
    // As for `pty`: once the program exits, the rest of its session is killed before it is reaped.
    let group = match crate::sys::group(&child) {
        Ok(group) => group,
        Err(error) => return Err(abandon(child, error)),
    };
    let ending = Ending {
        group,
        groups: groups.clone(),
        registered,
    };
    if let Err((child, error)) = start_waiter(child, Some(ending), sender) {
        return Err(abandon(child, error));
    }
    holder.write_metadata(&holder.state.lock().unwrap());
    // Never report a running program if no thread can serve the request to close it.
    let serving = holder.clone();
    if let Err(error) = thread::Builder::new().spawn(move || accept(&serving, listener)) {
        registered.kill(&groups);
        collect(&holder, messages);
        return Err(fail(error));
    }
    Ok((holder, messages))
}

/// The holder's listening socket and the inode it was bound as, to tell when the file was removed or replaced.
struct Listener {
    socket: UnixListener,
    inode: u64,
}

/// Bind the socket under a draft name and rename it into place, so a socket file at its path always listens: a client
/// refused there may remove it as stale.
fn listen(folder: &std::path::Path, id: &str, scope: &str) -> Result<Listener, Failure> {
    let draft = place::socket_draft(folder, id);
    let path = place::socket(folder, id);
    place::check_socket_path(&path)?;
    let display = path.to_string_lossy().into_owned();
    // The last holder can remove the empty folder between mkdir and bind. Once bound, even the draft keeps it.
    let socket = loop {
        let Some(checked) = place::scope_folder(scope, true)? else {
            continue;
        };
        if checked != folder {
            return Err(Failure::new(
                "EINVAL",
                "wrong folder for the terminal's scope",
            ));
        }
        let _ = std::fs::remove_file(&draft);
        match UnixListener::bind(&draft) {
            Ok(socket) => break socket,
            Err(error) if error.kind() == io::ErrorKind::NotFound => continue,
            Err(error) => return Err(Failure::io(&error, "bind", &display)),
        }
    };
    let placed = std::fs::set_permissions(&draft, std::fs::Permissions::from_mode(0o600))
        .and_then(|()| std::fs::rename(&draft, &path))
        .and_then(|()| std::fs::metadata(&path))
        .and_then(|metadata| socket.set_nonblocking(true).map(|()| metadata.ino()));
    match placed {
        Ok(inode) => Ok(Listener { socket, inode }),
        Err(error) => {
            let _ = std::fs::remove_file(&draft);
            Err(Failure::io(&error, "bind", &display))
        }
    }
}

/// Point stdin, stdout and stderr at `/dev/null`.
fn detach_stdio() {
    if let Ok(null) = std::fs::OpenOptions::new()
        .read(true)
        .write(true)
        .open("/dev/null")
    {
        for fd in 0..3 {
            // SAFETY: dup2 onto the standard descriptors, which this process owns.
            unsafe {
                libc::dup2(null.as_raw_fd(), fd);
            }
        }
    }
}

/// Keep the program's output until it exited and the terminal closed (or went silent after the exit, as for `pty`),
/// then record the exit.
fn collect(holder: &Holder, messages: Receiver<Message>) {
    let mut status = None;
    let mut ended = false;
    let mut idle_until: Option<Instant> = None;
    loop {
        if status.is_some() && ended {
            break;
        }
        let wait = match idle_until {
            Some(idle) => match idle.checked_duration_since(Instant::now()) {
                Some(wait) => wait,
                // A background job may keep the terminal open after the program exited.
                None => break,
            },
            None => Duration::from_secs(3600),
        };
        match messages.recv_timeout(wait) {
            Ok(Message::Data(_, bytes)) => {
                holder.state.lock().unwrap().ring.push(&bytes);
                holder.changed.notify_all();
                if status.is_some() {
                    idle_until = Some(Instant::now() + EXIT_GRACE);
                }
            }
            Ok(Message::Eof(_)) => ended = true,
            Ok(Message::Exit(exit)) => {
                status = Some(crate::sys::exit_code(exit));
                idle_until = Some(Instant::now() + EXIT_GRACE);
            }
            // Waiting failed, so the exit code is unknown; the session was killed.
            Ok(Message::WaitFailed(_)) => {
                status = Some(-1);
                idle_until = Some(Instant::now());
            }
            Ok(Message::Cancel | Message::Kill) | Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => break,
        }
    }
    holder.stop.store(true, Ordering::SeqCst);
    let mut state = holder.state.lock().unwrap();
    state.program = Program::Ended(status.unwrap_or(-1));
    holder.write_metadata(&state);
    drop(state);
    holder.changed.notify_all();
}

/// After the end: wait to be closed, or exit on its own a day later.
fn linger(holder: &Holder) -> i32 {
    let state = holder.state.lock().unwrap();
    let (state, _) = holder
        .changed
        .wait_timeout_while(state, ENDED_LIFETIME, |state| !state.closing)
        .unwrap();
    if state.closing {
        // The connection that closes the terminal exits the process once it answered.
        drop(state);
        loop {
            thread::park();
        }
    }
    place::remove(&holder.folder, &holder.id);
    0
}

/// Accept the daemon's connections, and put the socket back in place when it went missing.
fn accept(holder: &Arc<Holder>, mut listener: Listener) {
    let mut checked = Instant::now();
    loop {
        if readable(&listener.socket, 1000)
            && let Ok((stream, _)) = listener.socket.accept()
        {
            // Only the holder's user may attach; the folder is private too, this holds where it was not.
            if place::peer_uid(&stream).ok() == Some(place::uid())
                && stream.set_nonblocking(false).is_ok()
            {
                let holder = holder.clone();
                let _ = thread::Builder::new().spawn(move || serve(&holder, stream));
            }
        }
        if checked.elapsed() >= CHECK_INTERVAL {
            checked = Instant::now();
            if let Some(repaired) = repair(holder, &listener) {
                listener = repaired;
            }
        }
    }
}

/// A new socket when the old one's file was removed or replaced (by a cleaner of temporary files, say), with its
/// folders and the metadata recreated; `None` while all is in place, or when it cannot be recreated yet.
fn repair(holder: &Holder, listener: &Listener) -> Option<Listener> {
    let path = place::socket(&holder.folder, &holder.id);
    if std::fs::symlink_metadata(&path).is_ok_and(|metadata| metadata.ino() == listener.inode) {
        return None;
    }
    // Serialize repair with close so it cannot put the socket back after close removed it.
    let state = holder.state.lock().unwrap();
    if state.closing {
        return None;
    }
    let repaired = listen(&holder.folder, &holder.id, &holder.scope).ok()?;
    holder.write_metadata(&state);
    Some(repaired)
}

/// Whether the listener has a connection waiting, after at most `timeout_ms`.
fn readable(socket: &UnixListener, timeout_ms: i32) -> bool {
    let mut poll = libc::pollfd {
        fd: socket.as_raw_fd(),
        events: libc::POLLIN,
        revents: 0,
    };
    // SAFETY: one valid pollfd.
    unsafe { libc::poll(&mut poll, 1, timeout_ms) > 0 }
}

/// Frames to one connection; the attachment's output and replies to its requests share it.
type Writer = Arc<Mutex<BufWriter<UnixStream>>>;

fn send(writer: &Writer, frame: &Frame) -> bool {
    frame::write_frame(&mut *writer.lock().unwrap(), frame).is_ok()
}

/// One connection: its first frame says what it wants (docs/protocol.md has the internal protocol).
fn serve(holder: &Arc<Holder>, stream: UnixStream) {
    let (Ok(reading), Ok(writing)) = (stream.try_clone(), stream.try_clone()) else {
        return;
    };
    let mut reader = BufReader::new(reading);
    let writer: Writer = Arc::new(Mutex::new(BufWriter::new(writing)));
    let Ok(Some(first)) = frame::read_frame(&mut reader) else {
        return;
    };
    let reply = |result: Result<Value, Failure>| {
        send(
            &writer,
            &match result {
                Ok(json) => Frame::new(RESULT, first.id, json),
                Err(failure) => Frame::new(ERROR, first.id, failure.to_json()),
            },
        )
    };
    if first.json["protocol"].as_u64() != Some(PROTOCOL) {
        reply(Err(Failure::new(
            "EPROTO",
            "the kept terminal's holder speaks another version",
        )));
        return;
    }
    // A scope with the same folder name (a hash collision) does not see this terminal.
    if first.json["scope"].as_str() != Some(&holder.scope) {
        reply(Err(Failure::new("ENOENT", "no kept terminal with this id")));
        return;
    }
    match first.json["op"].as_str() {
        Some("info") => {
            reply(Ok(holder.info()));
        }
        Some("close") => {
            holder.close();
            reply(Ok(json!({})));
            std::process::exit(0);
        }
        Some("attach") => attach(holder, &first.json, &mut reader, &writer, &stream),
        _ => {
            reply(Err(Failure::new("EINVAL", "unknown holder operation")));
        }
    }
}

/// An attachment: output from the requested offset on one thread, the daemon's input, resizes and foreground queries
/// in order on this one, until the daemon detaches.
fn attach(
    holder: &Arc<Holder>,
    json: &Value,
    reader: &mut BufReader<UnixStream>,
    writer: &Writer,
    stream: &UnixStream,
) {
    let detached = Arc::new(AtomicBool::new(false));
    holder.state.lock().unwrap().sending += 1;
    let started = {
        let holder = holder.clone();
        let writer = writer.clone();
        let detached = detached.clone();
        let from = json["from"].as_u64().unwrap_or(0);
        let stream = stream.try_clone();
        thread::Builder::new().spawn(move || {
            send_output(&holder, &writer, from, &detached);
            // Everything through the end was sent: the daemon's read ends here.
            if let Ok(stream) = stream {
                let _ = stream.shutdown(Shutdown::Write);
            }
            holder.state.lock().unwrap().sending -= 1;
            holder.changed.notify_all();
        })
    };
    if started.is_err() {
        holder.state.lock().unwrap().sending -= 1;
        holder.changed.notify_all();
        return;
    }
    while let Ok(Some(request)) = frame::read_frame(reader) {
        match request.json["op"].as_str() {
            Some("write") => {
                if let Program::Running { input, .. } = &holder.state.lock().unwrap().program {
                    let _ = input.send(request.payload);
                }
            }
            Some("resize") => holder.resize(&request.json),
            Some("foreground") => {
                let reply = match holder.foreground() {
                    Ok(json) => Frame::new(RESULT, request.id, json),
                    Err(failure) => Frame::new(ERROR, request.id, failure.to_json()),
                };
                send(writer, &reply);
            }
            _ => {}
        }
    }
    // The sender tests detached under this lock. Do not lose the wakeup between its test and wait.
    let _state = holder.state.lock().unwrap();
    detached.store(true, Ordering::SeqCst);
    holder.changed.notify_all();
}

/// What an attachment sends next.
enum Next {
    Output(u64, Vec<u8>),
    Ended(i64, u64),
    Done,
    Detached,
}

/// Send `attached` (with the output's end at this moment: what comes before it is replay), then the kept output from `requested` on and live output; `ended` once the program ended, and
/// return once everything through its end was sent. An attachment that falls behind the ring skips ahead: the next
/// output's offset shows the gap.
fn send_output(holder: &Holder, writer: &Writer, requested: u64, detached: &AtomicBool) {
    let attached = {
        let state = holder.state.lock().unwrap();
        let from = requested.clamp(state.ring.start, state.ring.end());
        json!({
            "kind": "attached",
            "pid": holder.pid,
            "cols": state.cols,
            "rows": state.rows,
            "from": from,
            "skipped": state.ring.start.saturating_sub(requested),
            "end": state.ring.end(),
        })
    };
    let mut offset = attached["from"].as_u64().unwrap_or(0);
    if !send(writer, &Frame::new(EVENT, 0, attached)) {
        return;
    }
    let mut ended_sent = false;
    loop {
        let next = {
            let mut state = holder.state.lock().unwrap();
            loop {
                if detached.load(Ordering::SeqCst) {
                    break Next::Detached;
                }
                if let Some(code) = state.program.exit().filter(|_| !ended_sent) {
                    break Next::Ended(code, state.ring.end());
                }
                if offset < state.ring.end() {
                    let at = offset.max(state.ring.start);
                    break Next::Output(at, state.ring.read(at));
                }
                if state.program.exit().is_some() {
                    break Next::Done;
                }
                state = holder.changed.wait(state).unwrap();
            }
        };
        let frame = match next {
            Next::Output(at, bytes) => {
                offset = at + bytes.len() as u64;
                Frame::with_payload(EVENT, 0, json!({ "kind": "output", "offset": at }), bytes)
            }
            Next::Ended(code, end) => {
                ended_sent = true;
                Frame::new(
                    EVENT,
                    0,
                    json!({ "kind": "ended", "exitCode": code, "end": end }),
                )
            }
            Next::Done | Next::Detached => return,
        };
        if !send(writer, &frame) {
            return;
        }
    }
}

impl Holder {
    /// What `ptyList` reports about this terminal.
    fn info(&self) -> Value {
        let state = self.state.lock().unwrap();
        json!({
            "id": self.id,
            "pid": self.pid,
            "tag": self.tag,
            "cols": state.cols,
            "rows": state.rows,
            "startedAt": self.started_at,
            "end": state.ring.end(),
            "exitCode": state.program.exit(),
        })
    }

    /// The metadata file: who holds which program for which scope, and its end once it ended.
    fn write_metadata(&self, state: &State) {
        let metadata = json!({
            "holder": std::process::id(),
            "pid": self.pid,
            "scope": self.scope,
            "tag": self.tag,
            "cols": state.cols,
            "rows": state.rows,
            "startedAt": self.started_at,
            "exitCode": state.program.exit(),
            "end": state.program.exit().map(|_| state.ring.end()),
        });
        let draft = place::metadata_draft(&self.folder, &self.id);
        let written = std::fs::write(&draft, metadata.to_string())
            .and_then(|()| std::fs::rename(&draft, place::metadata(&self.folder, &self.id)));
        if written.is_err() {
            let _ = std::fs::remove_file(draft);
        }
    }

    fn resize(&self, json: &Value) {
        let size = |key: &str| json[key].as_u64().map(|value| value as u16);
        let (Some(cols), Some(rows)) = (size("cols"), size("rows")) else {
            return;
        };
        let mut state = self.state.lock().unwrap();
        if let Program::Running { master, .. } = &state.program
            && terminal::set_size(master, cols, rows).is_ok()
        {
            state.cols = cols;
            state.rows = rows;
            self.write_metadata(&state);
        }
    }

    fn foreground(&self) -> Result<Value, Failure> {
        let state = self.state.lock().unwrap();
        let Program::Running { master, .. } = &state.program else {
            return Err(Failure::new("EBADF", "the terminal has ended"));
        };
        let group = terminal::foreground(master)
            .map_err(|error| Failure::io(&error, "tcgetpgrp", "pty"))?;
        drop(state);
        if group <= 0 || group as u32 == self.pid {
            return Ok(json!({ "foreground": null }));
        }
        let name = terminal::process_name(group);
        Ok(json!({ "foreground": { "pid": group, "name": name } }))
    }

    /// Kill the program and its session, wait for its end and for attachments to send the output through it, and
    /// remove the files.
    fn close(&self) {
        self.state.lock().unwrap().closing = true;
        self.changed.notify_all();
        // Only while its registration stands: the waiter forgets it under the lock before reaping the program.
        self.registered.kill(&self.groups);
        let state = self.state.lock().unwrap();
        let (state, _) = self
            .changed
            .wait_timeout_while(state, KILL_LIMIT, |state| state.program.exit().is_none())
            .unwrap();
        let _ = self
            .changed
            .wait_timeout_while(state, DRAIN_LIMIT, |state| state.sending > 0)
            .unwrap();
        place::remove(&self.folder, &self.id);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_ring_keeps_the_last_bytes_at_their_offsets() {
        let mut ring = Ring::default();
        ring.push(&vec![1u8; RING_BYTES - 2]);
        ring.push(&[2, 3, 4, 5]);
        assert_eq!((ring.start, ring.end()), (2, RING_BYTES as u64 + 2));
        let tail = RING_BYTES as u64 - 2;
        assert_eq!(ring.read(tail), vec![2, 3, 4, 5]);
        assert_eq!(ring.read(ring.start).len(), CHUNK);
    }
}
