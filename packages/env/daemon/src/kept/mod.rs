//! Kept terminals: `pty` with `keep`, `ptyAttach`, `ptyList` and `ptyClose`. The program runs under a holder
//! (`pi-env hold`, holder.rs), a process of its own that outlives the daemon's connection, keeps the end of the output
//! and serves attachments, listed in the user's runtime folder (place.rs). The daemon's requests are attachments to it
//! (attachment.rs); cancelling one, or losing the connection, only detaches (docs/protocol.md).
//!
//! How daemon and holder reach each other differs per system (`unix.rs`: a Unix socket; `windows.rs`: a named pipe);
//! both offer the same names: `Stream`, `Listener`, `connect` and the holder's process setup.

mod attachment;
mod holder;
mod place;

#[cfg(unix)]
mod unix;
#[cfg(unix)]
use unix::*;

#[cfg(windows)]
mod windows;
#[cfg(windows)]
use windows::*;

pub use attachment::Attachment;
pub use holder::main as hold;

use crate::errors::Failure;
use crate::exec::Control;
use crate::frame::{self, ERROR, Frame, REQUEST};
use crate::output::Output;
use crate::pty::{PtyRequest, Terminals};
use serde_json::{Value, json};
use std::io::{self, BufReader};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::AtomicBool;
use std::thread;
use std::time::Duration;

/// The version of the daemon's protocol with its holders, which may be of another release.
const PROTOCOL: u64 = 1;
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
    // Checked here, so a bad request fails before a holder starts; the holder gets the profile's program itself.
    let request = PtyRequest::from_json(json)?;
    let json = &request.holder_json(json);
    let scope = scope(&json["keep"]["scope"])?;
    let folder = place::scope_path(scope);
    let terminal = place::new_id();
    check_address(&folder, &terminal)?;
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

/// Start `pi-env hold` outside the daemon's groups (`sys::spawn_detached`), so neither the daemon's exit nor its
/// killing of what it started reaches it; it reads the request on stdin and answers one line once the program runs.
fn start_holder(folder: &Path, terminal: &str, json: &Value) -> Result<(), Failure> {
    let failed = |error: io::Error| Failure::new("spawn_error", error.to_string());
    let executable = std::env::current_exe().map_err(failed)?;
    let args = [
        "hold".to_string(),
        folder.to_string_lossy().into_owned(),
        terminal.to_string(),
    ];
    let mut child =
        crate::sys::spawn_detached(&executable.to_string_lossy(), &args).map_err(failed)?;
    let request = serde_json::to_vec(json).unwrap_or_default();
    let never = AtomicBool::new(false);
    // Dropping stdin after the request ends the holder's read of it.
    let written = child.stdin.take().map(|stdin| {
        crate::sys::PipeWriter::new(stdin).is_ok_and(|mut stdin| stdin.write_all(&request, &never))
    });
    let mut line = Vec::new();
    if let Some(stdout) = child.stdout.take() {
        crate::sys::read_pipe(stdout, &never, |bytes| {
            line.extend_from_slice(bytes);
            !line.contains(&b'\n')
        });
    }
    // The holder is this process's child until it exits: reaped by a thread of its own, it leaves no zombie.
    let _ = thread::Builder::new().spawn(move || child.wait());
    let report: Value = serde_json::from_slice(&line).unwrap_or(Value::Null);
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
        Some(false) => Failure::new("spawn_error", "the kept terminal's holder took no request"),
        _ => Failure::new("spawn_error", "the kept terminal's holder did not start"),
    })
}

/// A connection to the holder of `terminal`; `ENOENT` when it does not exist, removing the files of a holder that
/// is gone.
fn open(scope: &str, terminal: &str) -> Result<(PathBuf, Stream), Failure> {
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
fn ask(mut stream: Stream, request: Value, limit: Duration) -> Result<Value, Failure> {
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

/// `ptyClose`: kill a kept terminal's program and everything in its group, and end its holder.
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
