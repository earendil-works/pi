//! Kept terminals: `pty` with `keep`, `ptyAttach`, `ptyList` and `ptyClose`. The program runs under a holder
//! (`pi-env hold`, holder.rs), a process of its own that outlives the daemon's connection, keeps the end of the output
//! and serves attachments on a Unix socket in the user's runtime folder (place.rs). The daemon's requests are
//! attachments to it (attachment.rs); cancelling one, or losing the connection, only detaches (docs/protocol.md).

#[cfg(unix)]
mod attachment;
#[cfg(unix)]
mod holder;
#[cfg(unix)]
mod place;

#[cfg(unix)]
pub use attachment::Attachment;
#[cfg(unix)]
pub use holder::main as hold;

/// The version of the daemon's protocol with its holders, which may be of another release.
#[cfg(unix)]
const PROTOCOL: u64 = 1;

#[cfg(not(unix))]
pub use other::{attach, close, list, start};

/// Windows: kept terminals need Unix.
#[cfg(not(unix))]
mod other {
    use crate::errors::Failure;
    use crate::exec::Control;
    use crate::output::Output;
    use crate::pty::Terminals;
    use serde_json::Value;
    use std::sync::Arc;

    fn unsupported() -> Failure {
        Failure::new("ENOTSUP", "Kept terminals are not supported on this system")
    }

    /// `pty` with `keep`: start a holder with the program, then attach from offset 0.
    pub fn start(
        _id: u32,
        _json: &Value,
        _output: &Arc<Output>,
        _control: &Control,
        _terminals: &Terminals,
    ) -> Result<Value, Failure> {
        Err(unsupported())
    }

    /// `ptyAttach`: attach to a kept terminal from an offset.
    pub fn attach(
        _id: u32,
        _json: &Value,
        _output: &Arc<Output>,
        _control: &Control,
        _terminals: &Terminals,
    ) -> Result<Value, Failure> {
        Err(unsupported())
    }

    /// `ptyList`: the kept terminals of a scope.
    pub fn list(_json: &Value) -> Result<Value, Failure> {
        Err(unsupported())
    }

    /// `ptyClose`: kill a kept terminal's program and end its holder.
    pub fn close(_json: &Value) -> Result<Value, Failure> {
        Err(unsupported())
    }
}

#[cfg(unix)]
pub use unix::{attach, close, list, start};

#[cfg(unix)]
mod unix {
    use super::{PROTOCOL, attachment, place};
    use crate::errors::Failure;
    use crate::exec::Control;
    use crate::frame::{self, ERROR, Frame, REQUEST};
    use crate::output::Output;
    use crate::pty::{PtyRequest, Terminals};
    use serde_json::{Map, Value, json};
    use std::io::{self, BufRead, BufReader, Write};
    use std::os::unix::net::UnixStream;
    use std::path::{Path, PathBuf};
    use std::process::{Command, Stdio};
    use std::sync::Arc;
    use std::thread;
    use std::time::Duration;

    /// How long `ptyList` waits for a holder's answer.
    const INFO_LIMIT: Duration = Duration::from_secs(5);
    /// How long `ptyClose` waits for a holder's answer; it waits up to 15 seconds for the program and attachments.
    const CLOSE_LIMIT: Duration = Duration::from_secs(30);

    fn scope(json: &Value) -> Result<&str, Failure> {
        json.as_str()
            .ok_or_else(|| Failure::new("EINVAL", "missing field scope"))
    }

    fn unknown() -> Failure {
        Failure::new("ENOENT", "no kept terminal with this id")
    }

    /// `pty` with `keep`: start a holder with the program, then attach from offset 0.
    pub fn start(
        id: u32,
        json: &Value,
        output: &Arc<Output>,
        control: &Control,
        terminals: &Terminals,
    ) -> Result<Value, Failure> {
        // Checked here too, so a bad request fails before a holder starts.
        PtyRequest::from_json(json)?;
        let scope = scope(&json["keep"]["scope"])?;
        let folder = place::scope_folder(scope, true)?.ok_or_else(unknown)?;
        let terminal = place::new_id();
        place::check_socket_path(&place::socket(&folder, &terminal))?;
        start_holder(&folder, &terminal, json)?;
        let stream = connect(&folder, &terminal).map_err(|error| {
            Failure::new(
                "spawn_error",
                format!("the kept terminal's holder does not answer: {error}"),
            )
        })?;
        attachment::follow(
            id,
            stream,
            json!({ "protocol": PROTOCOL, "scope": scope, "op": "attach", "from": 0 }),
            Some(terminal),
            output,
            control,
            terminals,
        )
    }

    /// Start `pi-env hold` in a session of its own, outside the daemon's process groups, so neither the daemon's exit
    /// nor its killing of what it started reaches it; it answers one line once the program runs.
    fn start_holder(folder: &Path, terminal: &str, json: &Value) -> Result<(), Failure> {
        let failed = |error: io::Error| Failure::new("spawn_error", error.to_string());
        let executable = std::env::current_exe().map_err(failed)?;
        let mut command = Command::new(executable);
        command
            .current_dir("/")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        let args = [
            "hold".to_string(),
            folder.to_string_lossy().into_owned(),
            terminal.to_string(),
        ];
        crate::sys::configure(&mut command, &args, &Map::new(), true);
        let mut child = command.spawn().map_err(failed)?;
        let request = serde_json::to_vec(json).unwrap_or_default();
        let written = child
            .stdin
            .take()
            .map(|mut stdin| stdin.write_all(&request));
        let mut line = String::new();
        if let Some(stdout) = child.stdout.take() {
            let _ = BufReader::new(stdout).read_line(&mut line);
        }
        // The holder is this process's child until it exits: reaped by a thread of its own, it leaves no zombie.
        let _ = thread::Builder::new().spawn(move || child.wait());
        let report: Value = serde_json::from_str(&line).unwrap_or(Value::Null);
        if report["pid"].is_u64() {
            return Ok(());
        }
        if let Some(error) = report["error"].as_object() {
            return Err(Failure::new(
                error
                    .get("code")
                    .and_then(Value::as_str)
                    .unwrap_or("spawn_error"),
                error.get("message").and_then(Value::as_str).unwrap_or(""),
            ));
        }
        Err(match written {
            Some(Err(error)) => failed(error),
            _ => Failure::new("spawn_error", "the kept terminal's holder did not start"),
        })
    }

    fn connect(folder: &Path, terminal: &str) -> io::Result<UnixStream> {
        UnixStream::connect(place::socket(folder, terminal))
    }

    /// A connection to the holder of `terminal`; `ENOENT` when it does not exist, removing the files of a holder that
    /// is gone.
    fn open(scope: &str, terminal: &str) -> Result<(PathBuf, UnixStream), Failure> {
        let folder = place::scope_folder(scope, false)?.ok_or_else(unknown)?;
        if !place::valid_id(terminal) {
            return Err(unknown());
        }
        match connect(&folder, terminal) {
            Ok(stream) => Ok((folder, stream)),
            Err(error) => {
                if is_gone(&error) {
                    place::remove(&folder, terminal);
                }
                Err(unknown())
            }
        }
    }

    /// Whether a refused connection means the holder is gone: its socket file is missing or nobody listens on it (a
    /// holder renames its socket into place only once it listens).
    fn is_gone(error: &io::Error) -> bool {
        matches!(
            error.kind(),
            io::ErrorKind::NotFound | io::ErrorKind::ConnectionRefused
        )
    }

    /// `ptyAttach`: attach to a kept terminal from an offset.
    pub fn attach(
        id: u32,
        json: &Value,
        output: &Arc<Output>,
        control: &Control,
        terminals: &Terminals,
    ) -> Result<Value, Failure> {
        let scope = scope(&json["scope"])?;
        let terminal = json["id"]
            .as_str()
            .ok_or_else(|| Failure::new("EINVAL", "missing field id"))?;
        let from = json["from"].as_u64().unwrap_or(0);
        let (_, stream) = open(scope, terminal)?;
        attachment::follow(
            id,
            stream,
            json!({ "protocol": PROTOCOL, "scope": scope, "op": "attach", "from": from }),
            None,
            output,
            control,
            terminals,
        )
    }

    /// Send one request to a holder and read its answer.
    fn ask(mut stream: UnixStream, request: Value, limit: Duration) -> Result<Value, Failure> {
        let broken = |error: io::Error| Failure::new("ECONNRESET", error.to_string());
        stream.set_read_timeout(Some(limit)).map_err(broken)?;
        frame::write_frame(&mut stream, &Frame::new(REQUEST, 1, request)).map_err(broken)?;
        match frame::read_frame(&mut BufReader::new(stream)).map_err(broken)? {
            Some(reply) if reply.kind == ERROR => Err(Failure::new(
                reply.json["code"].as_str().unwrap_or("unknown"),
                reply.json["message"].as_str().unwrap_or(""),
            )),
            Some(reply) => Ok(reply.json),
            None => Err(Failure::new(
                "ECONNRESET",
                "the kept terminal's holder ended",
            )),
        }
    }

    /// `ptyList`: the kept terminals of a scope, oldest first; the files of holders that are gone are removed.
    pub fn list(json: &Value) -> Result<Value, Failure> {
        let scope = scope(&json["scope"])?;
        let Some(folder) = place::scope_folder(scope, false)? else {
            return Ok(json!({ "terminals": [] }));
        };
        let mut terminals: Vec<Value> = place::ids(&folder)
            .into_iter()
            .filter_map(|terminal| match connect(&folder, &terminal) {
                Ok(stream) => {
                    let request = json!({ "protocol": PROTOCOL, "scope": scope, "op": "info" });
                    ask(stream, request, INFO_LIMIT).ok()
                }
                Err(error) => {
                    if is_gone(&error) {
                        place::remove(&folder, &terminal);
                    }
                    None
                }
            })
            .collect();
        terminals.sort_by_key(|terminal| terminal["startedAt"].as_u64());
        Ok(json!({ "terminals": terminals }))
    }

    /// `ptyClose`: kill a kept terminal's program and everything in its session, and end its holder.
    pub fn close(json: &Value) -> Result<Value, Failure> {
        let scope = scope(&json["scope"])?;
        let terminal = json["id"]
            .as_str()
            .ok_or_else(|| Failure::new("EINVAL", "missing field id"))?;
        let (_, stream) = open(scope, terminal)?;
        let request = json!({ "protocol": PROTOCOL, "scope": scope, "op": "close" });
        ask(stream, request, CLOSE_LIMIT)?;
        Ok(json!({}))
    }
}
