//! Stopping one `http` request: a cancel (frame type 5) ends it at any point with `aborted`, and its deadline
//! (`timeoutMs`, one bound for everything up to the response head) ends it with `ETIMEDOUT`. Each step that blocks
//! names how to wake it: closing the socket, ending a wait for a place or for a connect.

use crate::errors::Failure;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::thread;
use std::time::Instant;

type Wake = Box<dyn FnOnce() + Send>;

/// How one request is stopped, registered before it runs so a cancel that arrives first is not lost.
#[derive(Default)]
pub struct Cancel {
    /// Set once cancelled; body events waiting for room look at it.
    pub flag: AtomicBool,
    /// Set once the deadline passed before the response head.
    expired: AtomicBool,
    wake: Mutex<Option<Wake>>,
}

impl Cancel {
    /// Cancel the request: set the flag and wake the step it is in.
    pub fn cancel(&self) {
        self.stop(&self.flag);
    }

    /// End the request for its deadline, as a cancel does, with `ETIMEDOUT`.
    fn expire(&self) {
        self.stop(&self.expired);
    }

    fn stop(&self, reason: &AtomicBool) {
        let wake = {
            let mut wake = self.wake.lock().unwrap();
            reason.store(true, Ordering::SeqCst);
            wake.take()
        };
        if let Some(wake) = wake {
            wake();
        }
    }

    pub fn aborted(&self) -> bool {
        self.flag.load(Ordering::SeqCst)
    }

    /// The failure of a stopped request: `aborted` or `ETIMEDOUT`; `None` while it runs.
    pub fn stopped(&self) -> Option<Failure> {
        if self.aborted() {
            return Some(aborted());
        }
        self.expired
            .load(Ordering::SeqCst)
            .then(|| Failure::new("ETIMEDOUT", "the response head did not arrive in time"))
    }

    /// Wake the step that starts now with `wake` when stopped, in place of the previous step's; the failure if the
    /// request was stopped already.
    pub fn on_cancel(&self, wake: impl FnOnce() + Send + 'static) -> Result<(), Failure> {
        let mut slot = self.wake.lock().unwrap();
        if let Some(failure) = self.stopped() {
            return Err(failure);
        }
        *slot = Some(Box::new(wake));
        Ok(())
    }

    /// Forget the last step's wakeup (a socket that goes back to the pool); false if the request was stopped.
    pub fn release(&self) -> bool {
        let mut slot = self.wake.lock().unwrap();
        slot.take();
        self.stopped().is_none()
    }
}

/// The error of a cancelled request.
pub fn aborted() -> Failure {
    Failure::new("aborted", "aborted")
}

/// A request's deadline: a thread that expires its `Cancel` at `deadline` unless dropped first. Socket timeouts bound
/// each read on its own, so a head that drips in, or interim responses without end, would run past `timeoutMs`.
/// Dropping it ends the thread and waits for it, so no thread outlives the request and an expiry is either visible
/// once the drop returned or never happens.
pub struct Watchdog {
    disarmed: Arc<(Mutex<bool>, Condvar)>,
    thread: Option<thread::JoinHandle<()>>,
}

impl Watchdog {
    /// Watch `cancel` until `deadline`.
    pub fn start(cancel: &Arc<Cancel>, deadline: Instant) -> Result<Watchdog, Failure> {
        let disarmed = Arc::new((Mutex::new(false), Condvar::new()));
        let (watched, cancel) = (disarmed.clone(), cancel.clone());
        let thread = thread::Builder::new()
            .spawn(move || {
                let (lock, changed) = &*watched;
                let mut disarmed = lock.lock().unwrap();
                while !*disarmed {
                    let left = deadline.saturating_duration_since(Instant::now());
                    if left.is_zero() {
                        drop(disarmed);
                        return cancel.expire();
                    }
                    disarmed = changed.wait_timeout(disarmed, left).unwrap().0;
                }
            })
            .map_err(|error| Failure::new("EAGAIN", error.to_string()))?;
        Ok(Watchdog {
            disarmed,
            thread: Some(thread),
        })
    }
}

impl Drop for Watchdog {
    fn drop(&mut self) {
        {
            let (lock, changed) = &*self.disarmed;
            *lock.lock().unwrap() = true;
            changed.notify_all();
        }
        // Wakes at once: it only waits on the condition just signalled, or finishes an expiry.
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}
