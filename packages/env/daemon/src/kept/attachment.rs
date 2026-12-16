//! The daemon's side of one attachment to a kept terminal: it relays the holder's output as the request's events, and
//! `ptyWrite`, `ptyResize` and `ptyForeground` to the holder in arrival order. Cancelling the request, or the end of the
//! connection, only detaches.

use crate::errors::Failure;
use crate::exec::{Control, Message};
use crate::frame::{self, ERROR, EVENT, Frame, REQUEST, RESULT};
use crate::output::{Gate, Output};
use crate::pty::{Terminal, Terminals};
use serde_json::{Value, json};
use std::io::{BufReader, BufWriter};
use std::net::Shutdown;
use std::os::unix::net::UnixStream;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex};
use std::thread;

/// What `ptyWrite`, `ptyResize` and `ptyForeground` reach for an attachment.
pub struct Attachment {
    /// Frames for the holder, written in order by the attachment's writer thread.
    to_holder: Sender<Frame>,
    /// Set once the holder reported the program's end: input then fails with `EBADF`.
    ended: Arc<AtomicBool>,
    /// `ptyForeground` requests the holder has not answered; `None` once the attachment finished.
    asking: Arc<Mutex<Option<Vec<u32>>>>,
}

fn has_ended() -> Failure {
    Failure::new("EBADF", "the terminal has ended")
}

impl Attachment {
    fn send(&self, frame: Frame) -> Result<Value, Failure> {
        if self.ended.load(Ordering::SeqCst) {
            return Err(has_ended());
        }
        self.to_holder.send(frame).map_err(|_| has_ended())?;
        Ok(json!({}))
    }

    /// Queue input for the program.
    pub fn write(&self, payload: Vec<u8>) -> Result<Value, Failure> {
        self.send(Frame::with_payload(
            REQUEST,
            0,
            json!({ "op": "write" }),
            payload,
        ))
    }

    /// Queue a size change, in order with the input.
    pub fn resize(&self, cols: u16, rows: u16) -> Result<Value, Failure> {
        self.send(Frame::new(
            REQUEST,
            0,
            json!({ "op": "resize", "cols": cols, "rows": rows }),
        ))
    }

    /// Ask the holder for the foreground job; it answers request `id` itself, through `follow`.
    pub fn foreground(&self, id: u32) -> Result<(), Failure> {
        let mut asking = self.asking.lock().unwrap();
        let Some(asking) = asking.as_mut() else {
            return Err(has_ended());
        };
        self.send(Frame::new(REQUEST, id, json!({ "op": "foreground" })))?;
        asking.push(id);
        Ok(())
    }
}

/// Attach with `request` (the holder's `attach`) and relay until the program ended and its output through the end
/// was delivered, the request is cancelled (`aborted`; the program keeps running), or the holder is gone
/// (`ECONNRESET`). With `kept`, the first event is `pty`'s `started` with the terminal's id; otherwise `attached`.
pub fn follow(
    id: u32,
    stream: UnixStream,
    request: Value,
    kept: Option<String>,
    output: &Arc<Output>,
    control: &Control,
    terminals: &Terminals,
) -> Result<Value, Failure> {
    let (sender, receiver) = mpsc::channel();
    control.attach(sender);
    if control.aborted.load(Ordering::SeqCst) {
        return Err(Failure::new("aborted", "aborted"));
    }
    let broken = |error: std::io::Error| Failure::new("ECONNRESET", error.to_string());
    let failed = |error: std::io::Error| Failure::new("spawn_error", error.to_string());
    let mut writer = BufWriter::new(stream.try_clone().map_err(broken)?);
    frame::write_frame(&mut writer, &Frame::new(REQUEST, 0, request)).map_err(broken)?;
    let mut reader = BufReader::new(stream.try_clone().map_err(broken)?);
    let first = frame::read_frame(&mut reader)
        .map_err(broken)?
        .ok_or_else(|| Failure::new("ECONNRESET", "the kept terminal's holder ended"))?;
    if first.kind == ERROR {
        return Err(Failure::new(
            first.json["code"].as_str().unwrap_or("unknown"),
            first.json["message"].as_str().unwrap_or(""),
        ));
    }
    // Cancelling (either mode) detaches: shutting the socket down ends the reads below. The thread ends with the
    // request's control.
    let stop = Arc::new(AtomicBool::new(false));
    {
        let stream = stream.try_clone().map_err(broken)?;
        let stop = stop.clone();
        thread::Builder::new()
            .spawn(move || {
                for message in receiver {
                    if matches!(message, Message::Cancel | Message::Kill) {
                        stop.store(true, Ordering::SeqCst);
                        let _ = stream.shutdown(Shutdown::Both);
                        return;
                    }
                }
            })
            .map_err(failed)?;
    }
    // Reachable by `ptyWrite` and the rest before the client learns of it (as `pty` does): input sent right after
    // `started` or `attached` would otherwise find no terminal and be dropped.
    let (to_holder, frames) = mpsc::channel::<Frame>();
    thread::Builder::new()
        .spawn(move || {
            for frame in frames {
                if frame::write_frame(&mut writer, &frame).is_err() {
                    return;
                }
            }
        })
        .map_err(failed)?;
    let ended = Arc::new(AtomicBool::new(false));
    let asking = Arc::new(Mutex::new(Some(Vec::new())));
    terminals.lock().unwrap().insert(
        id,
        Arc::new(Terminal::Kept(Attachment {
            to_holder,
            ended: ended.clone(),
            asking: asking.clone(),
        })),
    );
    let event = match kept {
        Some(kept) => json!({ "kind": "started", "pid": first.json["pid"], "kept": kept }),
        None => first.json,
    };
    output.control(Frame::new(EVENT, id, event));

    // Like a full pipe: reading from the holder waits while the link is behind; the holder skips ahead if it must.
    let gate = Gate::new(output);
    let mut exit = None;
    while let Ok(Some(frame)) = frame::read_frame(&mut reader) {
        match (frame.kind, frame.json["kind"].as_str()) {
            (EVENT, Some("output")) => {
                let json = json!({ "kind": "output", "offset": frame.json["offset"] });
                gate.pass(&stop, || {
                    output.bulk(Frame::with_payload(EVENT, id, json, frame.payload), None);
                    true
                });
            }
            (EVENT, Some("ended")) => {
                ended.store(true, Ordering::SeqCst);
                exit = frame.json["exitCode"].as_i64();
            }
            (RESULT | ERROR, _) => {
                if let Some(asking) = asking.lock().unwrap().as_mut() {
                    asking.retain(|asked| *asked != frame.id);
                }
                output.control(frame);
            }
            _ => {}
        }
    }
    terminals.lock().unwrap().remove(&id);
    let _ = stream.shutdown(Shutdown::Both);
    for asked in asking.lock().unwrap().take().unwrap_or_default() {
        output.control(Frame::new(ERROR, asked, has_ended().to_json()));
    }
    if stop.load(Ordering::SeqCst) {
        return Err(Failure::new("aborted", "aborted"));
    }
    match exit {
        Some(code) => Ok(json!({ "exitCode": code })),
        None => Err(Failure::new(
            "ECONNRESET",
            "the kept terminal's holder ended before its program",
        )),
    }
}
