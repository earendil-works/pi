//! The body window of one `http` request: body bytes go out only within what the client has granted, 1 MiB at the
//! start and more with each `httpCredit` as its reader takes the body. A response nobody reads stops at the window,
//! on the machine, instead of filling the client's memory.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Condvar, Mutex};
use std::time::Duration;

/// Body bytes a request may send before the client grants more.
pub const WINDOW: u64 = 1024 * 1024;

/// The body bytes a request may still send.
pub struct Credit {
    available: Mutex<u64>,
    granted: Condvar,
}

impl Default for Credit {
    fn default() -> Credit {
        Credit {
            available: Mutex::new(WINDOW),
            granted: Condvar::new(),
        }
    }
}

impl Credit {
    /// Allow `bytes` more.
    pub fn grant(&self, bytes: u64) {
        let mut available = self.available.lock().unwrap();
        *available = available.saturating_add(bytes);
        self.granted.notify_all();
    }

    /// Wait until some bytes may go, unless `stop` is set (checked every 100 ms): how many, 0 when stopped.
    pub fn wait(&self, stop: &AtomicBool) -> u64 {
        let mut available = self.available.lock().unwrap();
        while *available == 0 {
            if stop.load(Ordering::SeqCst) {
                return 0;
            }
            available = self
                .granted
                .wait_timeout(available, Duration::from_millis(100))
                .unwrap()
                .0;
        }
        *available
    }

    /// Count `bytes` sent.
    pub fn spend(&self, bytes: u64) {
        *self.available.lock().unwrap() -= bytes;
    }
}
