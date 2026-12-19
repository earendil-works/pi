//! `pi-env hold <folder> <id>`: the holder of a kept terminal, a process of its own that outlives the daemon's
//! connection. The daemon starts it outside its groups with the `pty` request on stdin. It starts the program in a
//! pseudo-terminal as `pty` does, reports `{ pid }` or `{ error }` as one line on stdout, and then keeps the last 4 MiB
//! of output at absolute offsets and serves the daemon's attachments (`Listener`: a Unix socket, or on Windows a
//! named pipe), until the terminal is closed or a day after the program ended.

use super::{Listener, PROTOCOL, Stream, detach_stdio, place, prepare_holder};
use crate::errors::Failure;
use crate::exec::{Ending, Groups, Message, Registered, register, start_waiter};
use crate::frame::{self, ERROR, EVENT, Frame, RESULT};
use crate::pty::{EXIT_GRACE, Pty, PtyRequest, Started, foreground_json};
use serde_json::{Value, json};
use std::collections::VecDeque;
use std::io::{self, BufReader, BufWriter, Read, Write};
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
/// How often the holder checks that its socket and metadata are still in place, to recreate them after a cleaner of
/// temporary files removed them.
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
        pty: Arc<Pty>,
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
    prepare_holder();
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
    let request = PtyRequest::for_holder(&json)?;
    if !std::path::Path::new(&request.cwd).exists() {
        return Err(Failure::new(
            "spawn_error",
            format!("Working directory does not exist: {}", request.cwd),
        ));
    }
    let listener = Listener::bind(&folder, id, &scope)?;
    let fail = |error: io::Error| {
        place::remove(&folder, id);
        Failure::new("spawn_error", error.to_string())
    };
    let Started {
        pty,
        reader,
        mut writer,
        child,
        group,
    } = crate::pty::spawn(&request).inspect_err(|_| place::remove(&folder, id))?;
    let pid = child.id();
    let groups: Groups = Arc::new(Mutex::new(Default::default()));
    // As for `pty`: once the program exits, the rest of its session is killed before it is reaped.
    let registered = register(&groups, group);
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
            cols: request.cols,
            rows: request.rows,
            program: Program::Running {
                pty: Arc::new(pty),
                input,
            },
            sending: 0,
            closing: false,
        }),
        changed: Condvar::new(),
    });
    // A thread that cannot start fails the start; the program is killed and reaped.
    let abandon = |mut child: crate::sys::Child, error: io::Error| {
        registered.end(&groups);
        let _ = child.wait();
        fail(error)
    };
    let (sender, messages) = mpsc::channel();
    let started = {
        let sender = sender.clone();
        thread::Builder::new().spawn(move || {
            crate::sys::read_pipe(reader, &stop, |bytes| {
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
            if !writer.write_all(&bytes, &stop) {
                return;
            }
        }
    });
    if let Err(error) = started {
        return Err(abandon(child, error));
    }
    let ending = Ending {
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
    let running = std::mem::replace(&mut state.program, Program::Ended(status.unwrap_or(-1)));
    holder.write_metadata(&state);
    drop(state);
    holder.changed.notify_all();
    // Outside the lock: closing a Windows console waits for its host to exit.
    drop(running);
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

/// How long the listener waits for a connection before the holder looks at its files again.
const ACCEPT_WAIT: Duration = Duration::from_secs(1);

/// Accept the daemon's connections, and put the socket and metadata back in place when they went missing.
fn accept(holder: &Arc<Holder>, mut listener: Listener) {
    let mut checked = Instant::now();
    loop {
        match listener.accept(ACCEPT_WAIT) {
            Ok(Some(stream)) => {
                let holder = holder.clone();
                let _ = thread::Builder::new().spawn(move || serve(&holder, stream));
            }
            Ok(None) => {}
            // Out of descriptors or handles, say: wait as long as a quiet listener would rather than spin, and try
            // again. The program keeps running; giving up would end it over what passes.
            Err(_) => thread::sleep(ACCEPT_WAIT),
        }
        if checked.elapsed() >= CHECK_INTERVAL {
            checked = Instant::now();
            if let Some(repaired) = repair(holder, &listener) {
                listener = repaired;
            }
        }
    }
}

/// A new listener when the socket's file was removed or replaced (by a cleaner of temporary files, say), with its
/// folders and the metadata recreated, and the metadata recreated when only it is missing; `None` while all is in
/// place or nothing could be recreated yet.
fn repair(holder: &Holder, listener: &Listener) -> Option<Listener> {
    let listening = listener.in_place(&holder.folder, &holder.id);
    if listening && place::metadata(&holder.folder, &holder.id).exists() {
        return None;
    }
    // Serialize repair with close so it cannot put the files back after close removed them.
    let state = holder.state.lock().unwrap();
    if state.closing {
        return None;
    }
    let repaired = if listening {
        place::claim_folder(&holder.folder, &holder.scope).ok()?;
        None
    } else {
        Some(Listener::bind(&holder.folder, &holder.id, &holder.scope).ok()?)
    };
    holder.write_metadata(&state);
    repaired
}

/// Frames to one connection; the attachment's output and replies to its requests share it.
type Writer = Arc<Mutex<BufWriter<Stream>>>;

fn send(writer: &Writer, frame: &Frame) -> bool {
    frame::write_frame(&mut *writer.lock().unwrap(), frame).is_ok()
}

/// One connection: its first frame says what it wants (docs/protocol.md has the internal protocol).
fn serve(holder: &Arc<Holder>, stream: Stream) {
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
    reader: &mut BufReader<Stream>,
    writer: &Writer,
    stream: &Stream,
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
                stream.finish_writing();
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
        let write = || {
            std::fs::write(&draft, metadata.to_string())
                .and_then(|()| std::fs::rename(&draft, place::metadata(&self.folder, &self.id)))
        };
        let mut written = write();
        // The last holder of the scope may have removed the empty folder just now (on Windows nothing of a starting
        // holder's is in it before this file): claim it again, unless this terminal is being closed.
        if written.is_err()
            && !state.closing
            && place::claim_folder(&self.folder, &self.scope).is_ok()
        {
            written = write();
        }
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
        if let Program::Running { pty, .. } = &state.program
            && pty.resize(cols, rows).is_ok()
        {
            state.cols = cols;
            state.rows = rows;
            self.write_metadata(&state);
        }
    }

    fn foreground(&self) -> Result<Value, Failure> {
        let state = self.state.lock().unwrap();
        let Program::Running { pty, .. } = &state.program else {
            return Err(Failure::new("EBADF", "the terminal has ended"));
        };
        let pty = pty.clone();
        drop(state);
        Ok(foreground_json(pty.foreground()?))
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
