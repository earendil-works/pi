//! The channels of anonymous visitors to public forwards. Radius serves a machine at most 32 WebSocket clients and 128
//! HTTP requests at a time, the owner's included, and anyone may open channels to a public forward: visitors therefore
//! get only a few of each, and a channel beyond them is refused, which frees the relay's slot. A visitor's channels end
//! when their forward is removed, moves to another port or stops being public, so nobody keeps what the owner withdrew.
//! The owner's channels are neither counted nor ended.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

/// Anonymous WebSocket channels at a time, of Radius' 32 per machine.
const MAX_SOCKETS: usize = 8;
/// Anonymous HTTP requests at a time, of Radius' 128 per machine.
const MAX_REQUESTS: usize = 32;

/// What a visitor opened.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum VisitKind {
    Socket,
    Request,
}

/// Ends a visitor's channel.
pub type End = Box<dyn FnOnce() + Send>;

/// The visitors' channels, by forward.
#[derive(Default)]
pub struct Visitors {
    inner: Arc<Mutex<Inner>>,
}

#[derive(Default)]
struct Inner {
    next: u64,
    visits: HashMap<u64, Entry>,
}

struct Entry {
    forward: String,
    kind: VisitKind,
    ended: Arc<AtomicBool>,
    end: End,
}

/// An admitted visit, kept for as long as its channel runs; dropping it forgets the visit.
pub struct Visit {
    inner: Arc<Mutex<Inner>>,
    key: u64,
    ended: Arc<AtomicBool>,
}

impl Visitors {
    /// Admit a visit of `kind` to `forward`, which `end` ends; `None` while visitors hold the most channels of that kind.
    pub fn admit(&self, forward: &str, kind: VisitKind, end: End) -> Option<Visit> {
        let mut inner = self.inner.lock().unwrap();
        let limit = match kind {
            VisitKind::Socket => MAX_SOCKETS,
            VisitKind::Request => MAX_REQUESTS,
        };
        if inner
            .visits
            .values()
            .filter(|entry| entry.kind == kind)
            .count()
            >= limit
        {
            return None;
        }
        inner.next += 1;
        let key = inner.next;
        let ended = Arc::new(AtomicBool::new(false));
        inner.visits.insert(
            key,
            Entry {
                forward: forward.to_string(),
                kind,
                ended: ended.clone(),
                end,
            },
        );
        Some(Visit {
            inner: self.inner.clone(),
            key,
            ended,
        })
    }

    /// Take the visits of `forward` and mark them ended; the caller runs their ends once it holds no lock, since
    /// ending a channel writes to the relay.
    pub fn take(&self, forward: &str) -> Vec<End> {
        let mut inner = self.inner.lock().unwrap();
        let keys: Vec<u64> = inner
            .visits
            .iter()
            .filter(|(_, entry)| entry.forward == forward)
            .map(|(key, _)| *key)
            .collect();
        keys.into_iter()
            .filter_map(|key| inner.visits.remove(&key))
            .map(|entry| {
                entry.ended.store(true, Ordering::SeqCst);
                entry.end
            })
            .collect()
    }
}

impl Visit {
    /// Whether the visit was taken: a channel registered after its end ran must end itself.
    pub fn ended(&self) -> bool {
        self.ended.load(Ordering::SeqCst)
    }
}

impl Drop for Visit {
    fn drop(&mut self) {
        self.inner.lock().unwrap().visits.remove(&self.key);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicUsize;

    #[test]
    fn caps_each_kind_and_frees_a_slot_when_a_visit_ends() {
        let visitors = Visitors::default();
        let sockets: Vec<Visit> = (0..MAX_SOCKETS)
            .map(|_| {
                visitors
                    .admit("a", VisitKind::Socket, Box::new(|| {}))
                    .unwrap()
            })
            .collect();
        assert!(
            visitors
                .admit("b", VisitKind::Socket, Box::new(|| {}))
                .is_none()
        );
        // Requests count apart from sockets.
        assert!(
            visitors
                .admit("a", VisitKind::Request, Box::new(|| {}))
                .is_some()
        );
        drop(sockets);
        assert!(
            visitors
                .admit("b", VisitKind::Socket, Box::new(|| {}))
                .is_some()
        );
    }

    #[test]
    fn takes_the_visits_of_one_forward() {
        let visitors = Visitors::default();
        let ended = Arc::new(AtomicUsize::new(0));
        let end = || -> End {
            let ended = ended.clone();
            Box::new(move || {
                ended.fetch_add(1, Ordering::SeqCst);
            })
        };
        let first = visitors.admit("a", VisitKind::Socket, end()).unwrap();
        let second = visitors.admit("a", VisitKind::Request, end()).unwrap();
        let other = visitors.admit("b", VisitKind::Socket, end()).unwrap();
        for end in visitors.take("a") {
            end();
        }
        assert_eq!(ended.load(Ordering::SeqCst), 2);
        assert!(first.ended() && second.ended() && !other.ended());
        // Taken visits no longer count, though their channels have not dropped them yet.
        assert!(visitors.take("a").is_empty());
        assert_eq!(visitors.inner.lock().unwrap().visits.len(), 1);
    }
}
