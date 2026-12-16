//! One client's link, as every mode speaking the wire protocol runs it (docs/protocol.md): the sync line, the frame
//! writer on a thread of its own, a ping every 5 seconds, and the end of the link when nothing arrived for 30 seconds.
//! `serve`, the agent's env channels and `pi-env http` differ only in the operations they answer.

use crate::frame::{Frame, PING};
use crate::output::Output;
use serde_json::json;
use std::io::{self, BufReader, BufWriter, Read, Write};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const PING_INTERVAL: Duration = Duration::from_secs(5);
const SILENCE_LIMIT_MS: u64 = 30_000;

/// Run a link over stdin and stdout: the sync line `PI-ENV <token>\n`, then `serve`'s frames until stdin ends.
/// `silent` runs once when no byte arrived for 30 seconds.
pub fn stdio(
    token: &str,
    silent: impl FnOnce() + Send + 'static,
    serve: impl FnOnce(&Arc<Output>, &mut dyn Read) -> io::Result<()>,
) -> io::Result<()> {
    {
        let mut stdout = io::stdout().lock();
        writeln!(stdout, "PI-ENV {token}")?;
        stdout.flush()?;
    }
    run(
        io::stdin().lock(),
        || BufWriter::with_capacity(1 << 20, io::stdout().lock()),
        silent,
        serve,
    )
}

/// Run `serve` on frames from `input`, its replies going to the writer `writer` makes (on the writer's own thread),
/// with pings and the silence limit; `silent` runs once when no byte arrived for 30 seconds. Once `serve` returned
/// (input ended), the frames it queued are written before this returns.
pub fn run<W: Write>(
    input: impl Read,
    writer: impl FnOnce() -> W + Send + 'static,
    silent: impl FnOnce() + Send + 'static,
    serve: impl FnOnce(&Arc<Output>, &mut dyn Read) -> io::Result<()>,
) -> io::Result<()> {
    let output = Arc::new(Output::default());
    let writer = {
        let output = output.clone();
        thread::spawn(move || output.run(&mut writer()))
    };
    let last_seen = Arc::new(AtomicU64::new(now_ms()));
    let ended = Arc::new(AtomicBool::new(false));
    {
        let output = output.clone();
        let last_seen = last_seen.clone();
        let ended = ended.clone();
        thread::spawn(move || {
            loop {
                thread::sleep(PING_INTERVAL);
                if ended.load(Ordering::SeqCst) {
                    return;
                }
                output.control(Frame::new(PING, 0, json!({})));
                if now_ms().saturating_sub(last_seen.load(Ordering::Relaxed)) > SILENCE_LIMIT_MS {
                    silent();
                    return;
                }
            }
        });
    }
    let mut input = BufReader::with_capacity(
        1 << 20,
        Seen {
            inner: input,
            last_seen,
        },
    );
    let result = serve(&output, &mut input);
    ended.store(true, Ordering::SeqCst);
    output.close();
    let _ = writer.join();
    result
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_millis() as u64)
        .unwrap_or(0)
}

/// Input that records when bytes last arrived, so a large frame arriving slowly counts as a live client.
struct Seen<R> {
    inner: R,
    last_seen: Arc<AtomicU64>,
}

impl<R: Read> Read for Seen<R> {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        let read = self.inner.read(buffer)?;
        if read > 0 {
            self.last_seen.store(now_ms(), Ordering::Relaxed);
        }
        Ok(read)
    }
}
