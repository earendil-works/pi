//! pi-env: a small daemon that gives a Pi Durable host an execution environment on this machine over stdin/stdout
//! (docs/protocol.md). Started as `pi-env serve --token <hex>`, usually through `ssh`; `pi-env agent` serves the same
//! sessions through a Radius relay instead (docs/agent.md), and `pi-env http` makes HTTP requests from this machine
//! (docs/http.md).

mod agent;
mod decode;
mod errors;
mod exec;
mod frame;
mod fs;
mod http;
mod http1;
mod kept;
mod link;
mod list;
mod net;
mod output;
mod paths;
mod process;
mod pty;
mod scan;
mod search;
mod staged;
mod sys;
mod watch;
mod window;

use errors::Failure;
use exec::Control;
use frame::{CANCEL, ERROR, Frame, REQUEST, RESULT};
use output::Output;
use serde_json::{Value, json};
use staged::StagedWrite;
use std::collections::{HashMap, VecDeque};
use std::env;
use std::fs::{File, ReadDir};
use std::io::{self, Read, Write};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::thread;

const PROTOCOL: u64 = 1;
/// Operations added after protocol 1's first release; clients check `hello.features` before using them. `pty` marks
/// terminals on every system (Windows' daemons before it answered `pty` with `ENOTSUP`), `keptPty` kept terminals
/// (Windows' daemons before it had none), `stagedWrite` `write`'s `stage` with `stageChunk` and `commit`.
const FEATURES: &[&str] = &[
    "listFiles",
    "process",
    "fsyncdir",
    "search",
    "pty",
    "keptPty",
    "stagedWrite",
];
/// The npm package version this daemon ships with (build.rs).
const VERSION: &str = env!("PI_ENV_VERSION");
const SCAN_CHUNK: usize = 64 * 1024;
/// Threads for file operations; commands run on their own threads.
const WORKERS: usize = 16;
/// Open handles per connection, beyond which opening fails with `EMFILE`.
const MAX_HANDLES: usize = 4096;
/// Replies with larger payloads queue behind command output instead of going first.
const CONTROL_PAYLOAD: usize = 64 * 1024;

struct FileHandle {
    file: File,
    path: String,
    /// A failed chunk write poisons a write handle, so later chunks cannot leave a gap.
    failed: AtomicBool,
    /// Chunk writes run one at a time in arrival order, though the client sends several at once.
    serial: Mutex<Serial>,
}

#[derive(Default)]
struct Serial {
    jobs: VecDeque<Job>,
    running: bool,
}

struct DirHandle {
    entries: ReadDir,
    path: String,
}

enum Handle {
    File(Arc<FileHandle>),
    Dir(Arc<Mutex<DirHandle>>),
    Search(Arc<search::Search>),
    Staged(Arc<StagedWrite>),
}

type Job = Box<dyn FnOnce() + Send>;

struct Server {
    output: Arc<Output>,
    /// The agent's port forwards: only sessions of `pi-env agent` have the `forwards` operations.
    forwards: Option<Arc<agent::Forwards>>,
    tmpdir: String,
    handles: Mutex<HashMap<u64, Handle>>,
    next_handle: AtomicU64,
    controls: Mutex<HashMap<u32, Arc<Control>>>,
    groups: exec::Groups,
    terminals: pty::Terminals,
    processes: process::Processes,
}

/// The answer to `hello`, in every mode: the machine, this binary and the operations `features` names.
fn hello(tmpdir: &str, features: &[&str]) -> Value {
    let mut hello = json!({
        "protocol": PROTOCOL,
        "version": VERSION,
        "os": env::consts::OS,
        "arch": env::consts::ARCH,
        "home": sys::home(),
        "separator": sys::PATH_SEPARATOR,
        "tmpdir": tmpdir,
        "cwd": sys::cwd(),
        "driveCwds": sys::drive_cwds(),
        "pid": std::process::id(),
        // How a client starts this binary's other modes (`pi-env http`); absent if the system cannot tell.
        "exe": env::current_exe().ok().map(|path| path.to_string_lossy().into_owned()),
        "features": features,
    });
    // Windows: where the user's local data is, which places Pi's folders there (docs/paths.md). Left out elsewhere and
    // when unset, as clients read an absent field.
    if let Some(data_home) = env::var("LOCALAPPDATA").ok().filter(|_| cfg!(windows)) {
        hello["dataHome"] = json!(data_home);
    }
    hello
}

fn field<'a>(json: &'a Value, key: &str) -> Result<&'a str, Failure> {
    json[key]
        .as_str()
        .ok_or_else(|| Failure::new("EINVAL", format!("missing field {key}")))
}

fn number(json: &Value, key: &str) -> Result<u64, Failure> {
    json[key]
        .as_u64()
        .ok_or_else(|| Failure::new("EINVAL", format!("missing or invalid field {key}")))
}

fn flag(json: &Value, key: &str) -> bool {
    json[key].as_bool().unwrap_or(false)
}

impl Server {
    fn file(&self, json: &Value) -> Result<Arc<FileHandle>, Failure> {
        match self.handles.lock().unwrap().get(&number(json, "handle")?) {
            Some(Handle::File(file)) => Ok(file.clone()),
            Some(_) => Err(Failure::new("EBADF", "not a file handle")),
            None => Err(Failure::new("EBADF", "unknown handle")),
        }
    }

    fn staged(&self, json: &Value) -> Result<Arc<StagedWrite>, Failure> {
        match self.handles.lock().unwrap().get(&number(json, "handle")?) {
            Some(Handle::Staged(staged)) => Ok(staged.clone()),
            Some(_) => Err(Failure::new("EBADF", "not a staged write handle")),
            None => Err(Failure::new("EBADF", "unknown handle")),
        }
    }

    fn insert(&self, handle: Handle) -> Result<u64, Failure> {
        let mut handles = self.handles.lock().unwrap();
        if handles.len() >= MAX_HANDLES {
            return Err(Failure::new("EMFILE", "EMFILE: too many open files"));
        }
        let id = self.next_handle.fetch_add(1, Ordering::Relaxed);
        handles.insert(id, handle);
        Ok(id)
    }

    fn insert_file(&self, file: File, path: &str) -> Result<u64, Failure> {
        self.insert(Handle::File(Arc::new(FileHandle {
            file,
            path: path.to_string(),
            failed: AtomicBool::new(false),
            serial: Mutex::new(Serial::default()),
        })))
    }

    fn dispatch(
        &self,
        id: u32,
        json: &Value,
        payload: Vec<u8>,
        control: &Control,
    ) -> Result<(Value, Vec<u8>), Failure> {
        if json.is_null() {
            return Err(Failure::new("EINVAL", "invalid JSON"));
        }
        let op = json["op"].as_str().unwrap_or_default();
        let plain = |value: Result<Value, Failure>| value.map(|value| (value, Vec::new()));
        match op {
            "hello" => plain(Ok(hello(
                &self.tmpdir,
                &match self.forwards {
                    Some(_) => [FEATURES, &["forwards"]].concat(),
                    None => FEATURES.to_vec(),
                },
            ))),
            "lstat" => plain(fs::lstat(field(json, "path")?)),
            "realpath" => plain(fs::realpath(field(json, "path")?)),
            "write" if flag(json, "stage") => {
                let path = field(json, "path")?;
                let parents = json["parents"].as_bool().unwrap_or(true);
                let staged = StagedWrite::new(path, parents, number(json, "size")?, &payload)?;
                plain(Ok(
                    json!({ "handle": self.insert(Handle::Staged(Arc::new(staged)))? }),
                ))
            }
            "write" => {
                let path = field(json, "path")?;
                let parents = json["parents"].as_bool().unwrap_or(true);
                let file = fs::write(path, flag(json, "append"), parents, &payload)?;
                if !flag(json, "keep") {
                    return plain(Ok(json!({})));
                }
                plain(Ok(json!({ "handle": self.insert_file(file, path)? })))
            }
            "writeChunk" => {
                let handle = self.file(json)?;
                if handle.failed.load(Ordering::SeqCst) {
                    return Err(Failure::new("EBADF", "an earlier write failed"));
                }
                (&handle.file).write_all(&payload).map_err(|error| {
                    handle.failed.store(true, Ordering::SeqCst);
                    Failure::io(&error, "write", &handle.path)
                })?;
                plain(Ok(json!({})))
            }
            "stageChunk" => {
                let staged = self.staged(json)?;
                plain(
                    staged
                        .put(number(json, "offset")?, &payload)
                        .map(|()| json!({})),
                )
            }
            "commit" => {
                // Taken out under one lock, so a second commit cannot write again; a failed commit leaves nothing to
                // retry, as a failed `write` would.
                let id = number(json, "handle")?;
                let mut handles = self.handles.lock().unwrap();
                let staged = match handles.remove(&id) {
                    Some(Handle::Staged(staged)) => staged,
                    Some(other) => {
                        handles.insert(id, other);
                        return Err(Failure::new("EBADF", "not a staged write handle"));
                    }
                    None => return Err(Failure::new("EBADF", "unknown handle")),
                };
                drop(handles);
                plain(staged.commit().map(|()| json!({})))
            }
            "truncate" => plain(fs::truncate(field(json, "path")?, number(json, "size")?)),
            "fsync" => plain(fs::fsync(field(json, "path")?)),
            "fsyncdir" => plain(fs::fsync_dir(field(json, "path")?)),
            "rename" => plain(fs::rename(field(json, "path")?, field(json, "to")?)),
            "mkdir" => plain(fs::mkdir(field(json, "path")?, flag(json, "recursive"))),
            "rm" => plain(fs::rm(
                field(json, "path")?,
                flag(json, "recursive"),
                flag(json, "force"),
            )),
            "mkdtemp" => plain(fs::mkdtemp(field(json, "path")?)),
            "open" => {
                let path = field(json, "path")?;
                if json["mode"].as_str() == Some("read") {
                    // Node's `open(path, "r")`: any kind of file, blocking; reads report what the file is.
                    let file = sys::open(path, sys::OpenMode::Read)
                        .map_err(|error| Failure::io(&error, "open", path))?;
                    let stat = match file.metadata() {
                        Ok(metadata) => json!({ "stat": fs::info(path, &metadata) }),
                        Err(error) => {
                            json!({ "statError": Failure::io(&error, "fstat", path).to_json() })
                        }
                    };
                    let mut result = stat;
                    result["handle"] = json!(self.insert_file(file, path)?);
                    return plain(Ok(result));
                }
                let (file, info) = fs::open_reader(path, flag(json, "noFollow"))?;
                plain(Ok(
                    json!({ "handle": self.insert_file(file, path)?, "info": info }),
                ))
            }
            "pread" => {
                let handle = self.file(json)?;
                let length = (number(json, "length")? as usize).min(frame::MAX_PAYLOAD);
                let bytes = match json["offset"].as_u64() {
                    Some(offset) => fs::pread(&handle.file, &handle.path, offset, length)?,
                    None => fs::read(&handle.file, &handle.path, length)?,
                };
                Ok((json!({}), bytes))
            }
            "fstat" => {
                let handle = self.file(json)?;
                let metadata = handle
                    .file
                    .metadata()
                    .map_err(|error| Failure::io(&error, "fstat", &handle.path))?;
                plain(Ok(fs::info(&handle.path, &metadata)))
            }
            "scanLines" => {
                let handle = self.file(json)?;
                plain(scan_lines(&handle.file, &handle.path, json, control))
            }
            "opendir" => {
                let path = field(json, "path")?;
                let entries =
                    sys::read_dir(path).map_err(|error| Failure::io(&error, "opendir", path))?;
                let handle = self.insert(Handle::Dir(Arc::new(Mutex::new(DirHandle {
                    entries,
                    path: path.to_string(),
                }))))?;
                plain(Ok(json!({ "handle": handle })))
            }
            "readdir" => plain(self.read_dir(json)),
            "listFiles" => list::run(json, &|| control.aborted.load(Ordering::SeqCst)),
            "searchOpen" => {
                let search = search::open(json)?;
                plain(Ok(
                    json!({ "handle": self.insert(Handle::Search(Arc::new(search)))? }),
                ))
            }
            "searchQuery" => {
                // Cloned out of the map, so a slow query holds up no other request on handles.
                let search = match self.handles.lock().unwrap().get(&number(json, "handle")?) {
                    Some(Handle::Search(search)) => search.clone(),
                    _ => return Err(Failure::new("EBADF", "not a search handle")),
                };
                plain(search.query(json))
            }
            "close" => {
                self.handles
                    .lock()
                    .unwrap()
                    .remove(&number(json, "handle")?);
                plain(Ok(json!({})))
            }
            "exec" => plain(exec::run(
                id,
                exec::ExecRequest::from_json(json)?,
                &self.tmpdir,
                &self.output,
                control,
                &self.groups,
            )),
            "watch" => plain(watch::run(id, json, &self.output, control)),
            "pty" if !json["keep"].is_null() => plain(kept::start(
                id,
                json,
                &self.output,
                control,
                &self.terminals,
            )),
            "pty" => plain(pty::run(
                id,
                pty::PtyRequest::from_json(json)?,
                &self.output,
                control,
                &self.groups,
                &self.terminals,
            )),
            "ptyAttach" => plain(kept::attach(
                id,
                json,
                &self.output,
                control,
                &self.terminals,
            )),
            "ptyList" => plain(kept::list(json)),
            "ptyClose" => plain(kept::close(json)),
            "process" => plain(process::run(
                id,
                process::ProcessRequest::from_json(json)?,
                &self.output,
                control,
                &self.groups,
                &self.processes,
            )),
            "forwards" | "forwardSet" | "forwardRemove" if self.forwards.is_some() => {
                plain(self.forwards.as_ref().unwrap().handle(op, json))
            }
            _ => Err(Failure::new("EINVAL", format!("unknown operation {op}"))),
        }
    }

    fn read_dir(&self, json: &Value) -> Result<Value, Failure> {
        let max = number(json, "max")?.max(1) as usize;
        // Lock only this directory, so other requests are not held up by a slow listing.
        let dir = match self.handles.lock().unwrap().get(&number(json, "handle")?) {
            Some(Handle::Dir(dir)) => dir.clone(),
            _ => return Err(Failure::new("EBADF", "not a directory handle")),
        };
        let mut dir = dir.lock().unwrap();
        let mut entries = Vec::new();
        let mut done = false;
        while entries.len() < max {
            match dir.entries.next() {
                None => {
                    done = true;
                    break;
                }
                Some(Err(error)) => return Err(Failure::io(&error, "readdir", &dir.path)),
                Some(Ok(entry)) => entries.push(fs::dir_entry(&dir.path, &entry.file_name())),
            }
        }
        Ok(json!({ "entries": entries, "done": done }))
    }
}

fn scan_lines(file: &File, path: &str, json: &Value, control: &Control) -> Result<Value, Failure> {
    let start_line = number(json, "startLine")?;
    let end_line = json["endLine"].as_u64();
    if end_line.is_some_and(|end| end <= start_line) {
        return Err(Failure::new("EINVAL", "Invalid line range"));
    }
    let mut scanner = scan::LineScanner::new(start_line, end_line);
    let mut buffer = vec![0u8; SCAN_CHUNK];
    let mut position = 0u64;
    loop {
        if control.aborted.load(Ordering::SeqCst) {
            return Err(Failure::new("aborted", "aborted"));
        }
        let read = sys::read_at(file, &mut buffer, position)
            .map_err(|error| Failure::io(&error, "read", path))?;
        if read == 0 {
            return Ok(scanner.finish());
        }
        scanner.push(&buffer[..read]);
        position += read as u64;
    }
}

fn start_workers() -> Sender<Job> {
    let (jobs, queue) = mpsc::channel::<Job>();
    let queue = Arc::new(Mutex::new(queue));
    for _ in 0..WORKERS {
        let queue: Arc<Mutex<Receiver<Job>>> = queue.clone();
        thread::spawn(move || {
            loop {
                let job = queue.lock().unwrap().recv();
                match job {
                    Ok(job) => job(),
                    Err(_) => return,
                }
            }
        });
    }
    jobs
}

fn respond(server: &Server, id: u32, request: Frame, control: Arc<Control>) {
    let is_exec = matches!(
        request.json["op"].as_str(),
        Some("exec" | "pty" | "ptyAttach" | "process")
    );
    let reply = match server.dispatch(id, &request.json, request.payload, &control) {
        Ok((json, payload)) => Frame::with_payload(RESULT, id, json, payload),
        Err(failure) => Frame::new(ERROR, id, failure.to_json()),
    };
    server.controls.lock().unwrap().remove(&id);
    // A command's result follows its output; large payloads do not hold up pings and small replies.
    if is_exec || reply.payload.len() > CONTROL_PAYLOAD {
        server.output.bulk(reply, None);
    } else {
        server.output.control(reply);
    }
}

/// Queue `job` behind the handle's earlier chunk writes; one pool job drains the queue.
fn run_in_order(jobs: &Sender<Job>, handle: Arc<FileHandle>, job: Job) {
    let mut serial = handle.serial.lock().unwrap();
    serial.jobs.push_back(job);
    if serial.running {
        return;
    }
    serial.running = true;
    drop(serial);
    let _ = jobs.send(Box::new(move || {
        loop {
            let next = {
                let mut serial = handle.serial.lock().unwrap();
                let next = serial.jobs.pop_front();
                if next.is_none() {
                    serial.running = false;
                }
                next
            };
            match next {
                Some(job) => job(),
                None => return,
            }
        }
    }));
}

fn serve_frames(server: &Arc<Server>, input: &mut dyn Read) -> io::Result<()> {
    let jobs = start_workers();
    while let Some(request) = frame::read_frame(input)? {
        match request.kind {
            REQUEST
                if matches!(
                    request.json["op"].as_str(),
                    Some(
                        "ptyWrite"
                            | "ptyResize"
                            | "ptyForeground"
                            | "processWrite"
                            | "processCloseStdin"
                    )
                ) =>
            {
                // Answered here, in arrival order: through the worker pool, two writes could swap. `None`: a kept
                // terminal's holder answers on its own.
                let reply = match request.json["op"].as_str() {
                    Some("ptyWrite") => Some(pty::write(
                        &server.terminals,
                        &request.json,
                        request.payload,
                    )),
                    Some("ptyResize") => Some(pty::resize(&server.terminals, &request.json)),
                    Some("processWrite") => Some(process::write(
                        &server.processes,
                        &request.json,
                        request.payload,
                    )),
                    Some("processCloseStdin") => {
                        Some(process::close_stdin(&server.processes, &request.json))
                    }
                    _ => pty::foreground(&server.terminals, &request.json, request.id).transpose(),
                };
                match reply {
                    Some(Ok(json)) => server.output.control(Frame::new(RESULT, request.id, json)),
                    Some(Err(failure)) => {
                        server
                            .output
                            .control(Frame::new(ERROR, request.id, failure.to_json()))
                    }
                    None => {}
                }
            }
            REQUEST => {
                let id = request.id;
                // Registered before the request runs, so a cancel right behind it is not lost.
                let control = Arc::new(Control::default());
                server.controls.lock().unwrap().insert(id, control.clone());
                // Commands and watchers last; they get their own threads (watchers recurse through trees).
                if matches!(
                    request.json["op"].as_str(),
                    Some("exec" | "watch" | "pty" | "ptyAttach" | "process")
                ) {
                    let worker = server.clone();
                    let spawned = thread::Builder::new()
                        .stack_size(16 * 1024 * 1024)
                        .spawn(move || respond(&worker, id, request, control));
                    if let Err(error) = spawned {
                        server.controls.lock().unwrap().remove(&id);
                        let failure = Failure::new("spawn_error", error.to_string());
                        server
                            .output
                            .bulk(Frame::new(ERROR, id, failure.to_json()), None);
                    }
                } else {
                    let worker = server.clone();
                    let serial = match request.json["op"].as_str() {
                        Some("writeChunk") => server.file(&request.json).ok(),
                        _ => None,
                    };
                    let job: Job = Box::new(move || respond(&worker, id, request, control));
                    match serial {
                        Some(handle) => run_in_order(&jobs, handle, job),
                        None => {
                            let _ = jobs.send(job);
                        }
                    }
                }
            }
            CANCEL => {
                let control = server.controls.lock().unwrap().get(&request.id).cloned();
                if let Some(control) = control {
                    control.cancel(request.json["mode"].as_str() == Some("kill"));
                }
            }
            _ => {}
        }
    }
    Ok(())
}

fn serve(token: &str) -> io::Result<()> {
    let groups: exec::Groups = Arc::new(Mutex::new(Default::default()));
    {
        // A client that stops the daemon (Node's `child.kill()`), or a hangup, leaves nothing running either.
        let groups = groups.clone();
        sys::on_exit_signal(move |signal| {
            exec::kill_all(&groups);
            std::process::exit(128 + signal);
        });
    }
    let silent = {
        let groups = groups.clone();
        // A client that went silent (a phone that lost its network) leaves nothing running.
        move || {
            exec::kill_all(&groups);
            std::process::exit(0);
        }
    };
    let session = Session {
        groups,
        forwards: None,
    };
    link::stdio(token, silent, |output, input| {
        serve_session(output, input, session)
    })
}

/// What a session of `run_session` shares with its caller: the commands it started, and the agent's forwards.
struct Session {
    groups: exec::Groups,
    forwards: Option<Arc<agent::Forwards>>,
}

/// Serve one client's frames from `input`, writing replies to the writer `writer` makes (on the writer's own thread),
/// until input ends; then kill everything the session started. `silent` runs once when no byte arrived for 30 seconds.
fn run_session<W: Write>(
    input: impl Read,
    writer: impl FnOnce() -> W + Send + 'static,
    session: Session,
    silent: impl FnOnce() + Send + 'static,
) -> io::Result<()> {
    link::run(input, writer, silent, |output, input| {
        serve_session(output, input, session)
    })
}

/// Answer the frames of one session's link until input ends; then kill everything the session started.
fn serve_session(output: &Arc<Output>, input: &mut dyn Read, session: Session) -> io::Result<()> {
    let server = Arc::new(Server {
        output: output.clone(),
        forwards: session.forwards,
        tmpdir: sys::tmpdir(),
        handles: Mutex::new(HashMap::new()),
        next_handle: AtomicU64::new(1),
        controls: Mutex::new(HashMap::new()),
        groups: session.groups,
        terminals: Arc::new(Mutex::new(HashMap::new())),
        processes: Arc::new(Mutex::new(HashMap::new())),
    });
    let result = serve_frames(&server, input);
    // However input ended, the client is gone: stop everything it started. Cancelling every request also ends the
    // attachments to kept terminals, which only detach, in a process that lives on (`pi-env agent`).
    exec::kill_all(&server.groups);
    for control in server.controls.lock().unwrap().values() {
        control.cancel(false);
    }
    result
}

fn main() {
    let args: Vec<String> = env::args().collect();
    match args.get(1).map(String::as_str) {
        Some(mode @ ("serve" | "http")) => {
            let token = args
                .iter()
                .position(|arg| arg == "--token")
                .and_then(|index| args.get(index + 1));
            let Some(token) = token else {
                eprintln!("usage: pi-env {mode} --token <hex>");
                std::process::exit(2);
            };
            let served = match mode {
                "serve" => serve(token),
                _ => http::serve(token),
            };
            if let Err(error) = served {
                eprintln!("pi-env: {error}");
                std::process::exit(1);
            }
            // Request threads may still be blocked (a FIFO open, a connect); nothing is left to answer them.
            std::process::exit(0);
        }
        Some("--version") => println!("pi-env {VERSION}"),
        Some("hold") => std::process::exit(kept::hold(&args[2..])),
        Some(command @ ("agent" | "install" | "enroll" | "status" | "uninstall" | "paths")) => {
            std::process::exit(agent::main(command, &args[2..]));
        }
        _ => {
            eprintln!("usage: pi-env serve --token <hex>");
            eprintln!("       pi-env http --token <hex> (docs/http.md)");
            eprintln!(
                "       pi-env agent|install|enroll|status|uninstall|paths [options] (docs/agent.md)"
            );
            // The agent's options too: installers detect what this pi-env supports from them.
            eprintln!("{}", agent::USAGE);
            std::process::exit(2);
        }
    }
}
