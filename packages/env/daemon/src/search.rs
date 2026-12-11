//! `searchOpen` and `searchQuery`: fuzzy search for files and directories below a directory, for `@` completion. A
//! search walks its directory once, in the background, into memory; queries rank what it holds so far, so the first
//! results come while the walk goes on and typing never walks again.
//!
//! The tree is held as a tree: each entry its parent's index and its name in one shared buffer, 12 bytes plus the name
//! (a home folder's 500 000 entries in about 20 MB). The walk goes level by level, cheapest directory first: hidden
//! directories (a leading `.`) count `HIDDEN_COST` levels deeper. Deferred directories (the client's `defer` names,
//! such as `node_modules` and caches, and on macOS those with the hidden flag, which `~/Library` has) are listed but
//! read only once a query names them. A bound on the entries then cuts the deepest parts of a large tree, never its
//! top. A query naming a directory before its last `/` is answered below it, and the walk reads that part first.
//!
//! Ranking follows Codex's file search: nucleo's fzf-like score of the path; above it entries whose name matches well;
//! above those files named as the query (`README` for `readme`, also `README.md`) or starting with it (`Development`
//! for `dev`), and the shallowest folder named so (more folders of that name would crowd out the files). In that top
//! tier the shallower entry comes first, then a name that is the query before one that only starts with it: a person
//! typing `@dev` means `Development/` sooner than a `DEV.md` five folders down. Other ties go to the entry the walk
//! found cheapest. An entry whose
//! parent's path matches already ranks by its own name only. A query passes the entries once, in walk order (parents
//! first), carrying each directory's progress through the query's words to its entries; nucleo scores only the few
//! entries whose own name completes the match.

use crate::errors::Failure;
use ignore::Match;
use ignore::gitignore::{Gitignore, GitignoreBuilder};
use nucleo_matcher::pattern::{Atom, AtomKind, CaseMatching, Normalization, Pattern};
use nucleo_matcher::{Config, Matcher, Utf32Str};
use serde_json::{Value, json};
use std::cmp::Ordering as Order;
use std::collections::{BinaryHeap, HashMap};
use std::ffi::OsString;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex, RwLock};
use std::thread;

const DEFAULT_MAX_ENTRIES: u64 = 500_000;
/// How many levels deeper a hidden directory's entries count.
const HIDDEN_COST: u32 = 3;
/// Threads reading directories; reads wait on the disk, so a few overlap them well.
const WALKERS: usize = 4;
const DEFAULT_LIMIT: u64 = 20;
const MAX_LIMIT: u64 = 200;
/// Above any score of one nucleo atom (a `u16`): each tier of name matches outranks the tiers below it.
const TIER: u32 = u16::MAX as u32 + 1;
/// The base of the top tier, entries named as the query or starting with it (`top`): above every other tier, also less
/// the most a depth takes off.
const EXACT: u32 = 3 * TIER;
/// A file's name matches well when it scores at least this share of the query matched against itself. Codex lifts
/// every name match, but a name the query is scattered over (`devpi` in `DataModelVersion.plist`, 66%) then beats a
/// path matching well (`Development/pi`); a word inside a name (`viewmodel` in `ChatViewModel.kt`) scores 83%.
const GOOD_NAME: (u32, u32) = (3, 4);
/// The same for folders, stricter: the query nearly whole in the name (`plug` in `plugins`). A folder named loosely
/// (`vm` in `viewmodel`, 76%) would push out the files the query names (`ChatViewModel.kt`).
const GOOD_FOLDER_NAME: (u32, u32) = (9, 10);
/// What a file name matching less well adds: one matched character's worth (nucleo's `SCORE_MATCH`), so it wins ties
/// with the same match in a folder's name.
const NAME_MATCH: u32 = 16;
/// The parent of the root's own entries.
const ROOT: u32 = u32::MAX;

/// An open search; dropping it (the `close` of its handle, or the end of the session) stops its walk.
pub struct Search {
    shared: Arc<Shared>,
}

impl Drop for Search {
    fn drop(&mut self) {
        // Under the queue's lock, so no walker checks the flag and then misses the wake-up.
        let _queue = self.shared.queue.lock().unwrap();
        self.shared.stopped.store(true, Ordering::SeqCst);
        self.shared.wake.notify_all();
    }
}

struct Options {
    /// Skip what git ignores inside git work trees.
    gitignore: bool,
    /// Names skipped with everything below them, in addition to `.git`.
    exclude: Vec<OsString>,
    /// Names of directories listed but read only when a query names them; `*.ext` matches a suffix.
    defer: Vec<String>,
    max_entries: usize,
}

struct Shared {
    root: PathBuf,
    options: Options,
    corpus: RwLock<Corpus>,
    queue: Mutex<Queue>,
    wake: Condvar,
    stopped: AtomicBool,
}

#[derive(Default)]
struct Corpus {
    /// Every entry's name, back to back.
    names: Vec<u8>,
    /// In walk order: a directory comes before its entries.
    entries: Vec<Entry>,
    /// `max_entries` ended the walk.
    truncated: bool,
}

#[derive(Clone, Copy)]
struct Entry {
    /// The directory's index, `ROOT` for the root's own entries.
    parent: u32,
    /// The name's place in `Corpus::names`.
    name: u32,
    length: u16,
    /// The walk's cost of the entry: its depth, hidden names counting `HIDDEN_COST` more each.
    cost: u8,
    dir: bool,
}

impl Corpus {
    fn name(&self, index: u32) -> &str {
        let entry = &self.entries[index as usize];
        let start = entry.name as usize;
        // Names enter as `str`, so every name's bytes are UTF-8.
        std::str::from_utf8(&self.names[start..start + entry.length as usize]).unwrap_or_default()
    }

    /// The path of entry `index` below directory `from` (`ROOT`: the searched directory), into `path`.
    fn path_into(&self, index: u32, from: u32, path: &mut String) {
        path.clear();
        let mut chain = Vec::new();
        let mut at = index;
        while at != from && at != ROOT {
            chain.push(at);
            at = self.entries[at as usize].parent;
        }
        for (position, at) in chain.iter().rev().enumerate() {
            if position > 0 {
                path.push('/');
            }
            path.push_str(self.name(*at));
        }
    }

    fn path(&self, index: u32) -> String {
        let mut path = String::new();
        self.path_into(index, ROOT, &mut path);
        path
    }

    /// Whether entry `index` is directory `dir` or below it.
    fn below(&self, index: u32, dir: u32) -> bool {
        let mut at = index;
        while at != ROOT {
            if at == dir {
                return true;
            }
            at = self.entries[at as usize].parent;
        }
        dir == ROOT
    }
}

#[derive(Default)]
struct Queue {
    pending: BinaryHeap<Pending>,
    /// Deferred directories not read yet, with the ignore rules for their entries.
    deferred: HashMap<u32, Option<Arc<Ignores>>>,
    /// Walkers reading a directory now.
    busy: usize,
    /// Walker threads alive: none once the walk is over, until a query names a deferred directory.
    walkers: usize,
    /// The directory queries name now: its part of the tree is read first.
    focus: Option<u32>,
    next: u64,
}

impl Queue {
    fn push(&mut self, corpus: &Corpus, dir: u32, cost: u32, ignores: Option<Arc<Ignores>>) {
        let focused = self.focus.is_some_and(|focus| corpus.below(dir, focus));
        self.pending.push(Pending {
            focused,
            cost,
            seq: self.next,
            dir,
            ignores,
        });
        self.next += 1;
    }
}

/// A directory waiting to be read, with the ignore rules that apply to its entries.
struct Pending {
    focused: bool,
    cost: u32,
    seq: u64,
    /// Its entry, `ROOT` for the searched directory.
    dir: u32,
    ignores: Option<Arc<Ignores>>,
}

impl Pending {
    fn key(&self) -> (bool, u32, u64) {
        (!self.focused, self.cost, self.seq)
    }
}

impl PartialEq for Pending {
    fn eq(&self, other: &Self) -> bool {
        self.key() == other.key()
    }
}

impl Eq for Pending {}

impl PartialOrd for Pending {
    fn partial_cmp(&self, other: &Self) -> Option<Order> {
        Some(self.cmp(other))
    }
}

impl Ord for Pending {
    // The heap pops its greatest: the focused, then cheapest, then earliest directory.
    fn cmp(&self, other: &Self) -> Order {
        other.key().cmp(&self.key())
    }
}

/// Gitignore rules in git's precedence: a directory's own `.gitignore`, then its parents' up to the work tree's root,
/// then `.git/info/exclude`, then the global excludes file. The first that matches decides.
struct Ignores {
    rules: Gitignore,
    parent: Option<Arc<Ignores>>,
}

impl Ignores {
    fn ignored(&self, path: &Path, dir: bool) -> bool {
        let mut at = Some(self);
        while let Some(ignores) = at {
            match ignores.rules.matched(path, dir) {
                Match::Ignore(_) => return true,
                Match::Whitelist(_) => return false,
                Match::None => at = ignores.parent.as_deref(),
            }
        }
        false
    }
}

/// `searchOpen { path, gitignore?, exclude?, defer?, maxEntries? }`: starts the walk of `path` and returns at once.
pub fn open(json: &Value) -> Result<Search, Failure> {
    let root = json["path"]
        .as_str()
        .ok_or_else(|| Failure::new("EINVAL", "missing field path"))?;
    let metadata = fs::metadata(root).map_err(|error| Failure::io(&error, "scandir", root))?;
    if !metadata.is_dir() {
        return Err(Failure::new(
            "ENOTDIR",
            format!("ENOTDIR: not a directory, scandir '{root}'"),
        )
        .path(root));
    }
    let walkers = thread::available_parallelism()
        .map(|count| count.get())
        .unwrap_or(1)
        .min(WALKERS);
    start(PathBuf::from(root), options(json)?, walkers)
}

/// The search of `root`, walked by `walkers` threads.
fn start(root: PathBuf, options: Options, walkers: usize) -> Result<Search, Failure> {
    let ignores = if options.gitignore {
        inherited_ignores(&root)
    } else {
        None
    };
    let mut queue = Queue::default();
    queue.push(&Corpus::default(), ROOT, 0, ignores);
    let shared = Arc::new(Shared {
        root,
        options,
        corpus: RwLock::new(Corpus::default()),
        queue: Mutex::new(queue),
        wake: Condvar::new(),
        stopped: AtomicBool::new(false),
    });
    let mut queue = shared.queue.lock().unwrap();
    spawn_walkers(&shared, &mut queue, walkers)?;
    drop(queue);
    Ok(Search { shared })
}

/// Starts `count` walkers, counted in `queue` (whose lock the caller holds).
fn spawn_walkers(shared: &Arc<Shared>, queue: &mut Queue, count: usize) -> Result<(), Failure> {
    for _ in 0..count {
        let shared = shared.clone();
        thread::Builder::new()
            .spawn(move || walk(&shared))
            .map_err(|error| Failure::new("spawn_error", error.to_string()))?;
        queue.walkers += 1;
    }
    Ok(())
}

fn options(json: &Value) -> Result<Options, Failure> {
    let names = |key: &str| -> Result<Vec<String>, Failure> {
        match &json[key] {
            Value::Null => Ok(Vec::new()),
            Value::Array(names) => names
                .iter()
                .map(|name| name.as_str().map(String::from))
                .collect::<Option<Vec<_>>>()
                .ok_or_else(|| Failure::new("EINVAL", format!("invalid field {key}"))),
            _ => Err(Failure::new("EINVAL", format!("invalid field {key}"))),
        }
    };
    let max_entries = match &json["maxEntries"] {
        Value::Null => DEFAULT_MAX_ENTRIES,
        value => value
            .as_u64()
            .ok_or_else(|| Failure::new("EINVAL", "invalid field maxEntries"))?,
    };
    Ok(Options {
        gitignore: json["gitignore"].as_bool().unwrap_or(true),
        exclude: names("exclude")?.into_iter().map(OsString::from).collect(),
        defer: names("defer")?,
        // Entry indices are `u32`, `ROOT` reserved.
        max_entries: max_entries.min(u64::from(ROOT - 1)) as usize,
    })
}

/// The rules that apply to `root`'s entries from above it: those of the work tree it is inside, down to its parent.
/// `None` outside work trees, and at a work tree's root (its read starts the rules).
fn inherited_ignores(root: &Path) -> Option<Arc<Ignores>> {
    let top = root
        .ancestors()
        .skip(1)
        .find(|dir| dir.join(".git").exists())?;
    let mut ignores = work_tree_ignores(top);
    let below: Vec<&Path> = root
        .ancestors()
        .skip(1)
        .take_while(|dir| *dir != top)
        .collect();
    for dir in std::iter::once(top).chain(below.into_iter().rev()) {
        ignores = with_gitignore(ignores, dir);
    }
    Some(ignores)
}

/// The rules of a work tree rooted at `top` before any `.gitignore`: the global excludes file and `info/exclude`.
fn work_tree_ignores(top: &Path) -> Arc<Ignores> {
    let (global, _) = GitignoreBuilder::new(top).build_global();
    let mut exclude = GitignoreBuilder::new(top);
    exclude.add(top.join(".git/info/exclude"));
    Arc::new(Ignores {
        rules: exclude.build().unwrap_or_else(|_| Gitignore::empty()),
        parent: Some(Arc::new(Ignores {
            rules: global,
            parent: None,
        })),
    })
}

/// `ignores` with `dir`'s `.gitignore` in front, when it has one.
fn with_gitignore(ignores: Arc<Ignores>, dir: &Path) -> Arc<Ignores> {
    let file = dir.join(".gitignore");
    if !file.is_file() {
        return ignores;
    }
    let mut builder = GitignoreBuilder::new(dir);
    builder.add(file);
    match builder.build() {
        Ok(rules) if !rules.is_empty() => Arc::new(Ignores {
            rules,
            parent: Some(ignores),
        }),
        _ => ignores,
    }
}

/// An entry as a walker found it, before the corpus holds it.
struct Found {
    name: String,
    kind: Kind,
    /// What it adds to its directory's cost.
    extra: u32,
}

#[derive(Clone, Copy, PartialEq)]
enum Kind {
    File,
    Dir,
    /// A directory read only once a query names it.
    Deferred,
}

/// One walker: takes the next directory, reads it, records its entries and queues its directories, until nothing is
/// left, the bound is reached, or the search is closed.
fn walk(shared: &Shared) {
    while let Some(pending) = next(shared) {
        let (found, ignores) = read(shared, &pending);
        // The corpus is never locked inside the queue's lock: a query holds the corpus while it locks the queue.
        let (first, recorded) = record(shared, &pending, &found);
        let corpus = shared.corpus.read().unwrap();
        let mut queue = shared.queue.lock().unwrap();
        queue.busy -= 1;
        if recorded == found.len() {
            for (offset, entry) in found.iter().enumerate() {
                let index = first + offset as u32;
                match entry.kind {
                    Kind::File => {}
                    Kind::Dir => {
                        let cost = pending.cost + 1 + entry.extra;
                        queue.push(&corpus, index, cost, ignores.clone());
                    }
                    Kind::Deferred => {
                        queue.deferred.insert(index, ignores.clone());
                    }
                }
            }
        } else {
            queue.pending = BinaryHeap::new();
            queue.deferred = HashMap::new();
        }
        drop(queue);
        drop(corpus);
        shared.wake.notify_all();
    }
}

/// The next directory to read, waiting while others are being read (they may queue more); `None` once nothing is left
/// (the walker then ends).
fn next(shared: &Shared) -> Option<Pending> {
    let mut queue = shared.queue.lock().unwrap();
    loop {
        if shared.stopped.load(Ordering::SeqCst) {
            queue.walkers -= 1;
            return None;
        }
        if let Some(pending) = queue.pending.pop() {
            queue.busy += 1;
            return Some(pending);
        }
        if queue.busy == 0 {
            queue.walkers -= 1;
            // Nothing can queue more now; the waiting walkers see the same and end too.
            shared.wake.notify_all();
            return None;
        }
        queue = shared.wake.wait(queue).unwrap();
    }
}

/// `pending`'s entries in name order, without ignored and excluded ones, and the ignore rules for their entries.
fn read(shared: &Shared, pending: &Pending) -> (Vec<Found>, Option<Arc<Ignores>>) {
    let dir = if pending.dir == ROOT {
        shared.root.clone()
    } else {
        shared
            .root
            .join(shared.corpus.read().unwrap().path(pending.dir))
    };
    let Ok(listing) = fs::read_dir(&dir) else {
        return (Vec::new(), None);
    };
    // Names and kinds only: a `DirEntry` holds the system's whole `dirent` (over 1 KB on macOS), and a folder of a
    // hundred thousand files would hold a hundred megabytes of them.
    let children: Vec<(OsString, bool)> = listing
        .filter_map(Result::ok)
        .filter_map(|child| Some((child.file_name(), child.file_type().ok()?.is_dir())))
        .collect();
    let mut ignores = pending.ignores.clone();
    if shared.options.gitignore {
        if children.iter().any(|(name, _)| name == ".git") {
            ignores = Some(work_tree_ignores(&dir));
        }
        ignores = ignores.map(|ignores| with_gitignore(ignores, &dir));
    }
    let mut found = Vec::with_capacity(children.len());
    for (name, is_dir) in children {
        if name == ".git" || shared.options.exclude.contains(&name) {
            continue;
        }
        let full = dir.join(&name);
        if ignores
            .as_deref()
            .is_some_and(|ignores| ignores.ignored(&full, is_dir))
        {
            continue;
        }
        let name = name.to_string_lossy().into_owned();
        let kind = if !is_dir {
            Kind::File
        } else if deferred(&shared.options.defer, &name) || flagged_hidden(&full) {
            Kind::Deferred
        } else {
            Kind::Dir
        };
        let extra = if name.starts_with('.') {
            HIDDEN_COST
        } else {
            0
        };
        found.push(Found { name, kind, extra });
    }
    found.sort_unstable_by(|a, b| a.name.cmp(&b.name));
    (found, ignores)
}

/// Whether a directory named `name` is deferred by `defer` (names, `*.ext` suffixes).
fn deferred(defer: &[String], name: &str) -> bool {
    defer.iter().any(|pattern| match pattern.strip_prefix('*') {
        Some(suffix) => name.ends_with(suffix),
        None => pattern == name,
    })
}

/// macOS hides some directories by a flag instead of a name (`~/Library`).
#[cfg(target_os = "macos")]
fn flagged_hidden(path: &Path) -> bool {
    use std::os::macos::fs::MetadataExt;
    const UF_HIDDEN: u32 = 0x8000;
    fs::symlink_metadata(path).is_ok_and(|metadata| metadata.st_flags() & UF_HIDDEN != 0)
}

#[cfg(not(target_os = "macos"))]
fn flagged_hidden(_path: &Path) -> bool {
    false
}

/// Adds `pending`'s entries to the corpus: the index of the first and how many fit (fewer than all once the bound is
/// reached; the walk then ends).
fn record(shared: &Shared, pending: &Pending, found: &[Found]) -> (u32, usize) {
    let mut corpus = shared.corpus.write().unwrap();
    let first = corpus.entries.len() as u32;
    let room = shared
        .options
        .max_entries
        .saturating_sub(corpus.entries.len());
    let parent_cost = if pending.dir == ROOT {
        0
    } else {
        u32::from(corpus.entries[pending.dir as usize].cost)
    };
    let mut recorded = 0;
    for entry in found.iter().take(room) {
        // Names are at most 255 bytes on every file system.
        let length = entry.name.len().min(usize::from(u16::MAX)) as u16;
        let name = corpus.names.len() as u32;
        corpus.names.extend_from_slice(entry.name.as_bytes());
        corpus.entries.push(Entry {
            parent: pending.dir,
            name,
            length,
            cost: (parent_cost + 1 + entry.extra).min(u32::from(u8::MAX)) as u8,
            dir: entry.kind != Kind::File,
        });
        recorded += 1;
    }
    if recorded < found.len() {
        corpus.truncated = true;
    }
    (first, recorded)
}

impl Search {
    /// `searchQuery { handle, query, limit? }`: the best matches of what the walk found so far.
    pub fn query(&self, json: &Value) -> Result<Value, Failure> {
        let text = json["query"]
            .as_str()
            .ok_or_else(|| Failure::new("EINVAL", "missing field query"))?;
        let limit = match &json["limit"] {
            Value::Null => DEFAULT_LIMIT,
            value => value
                .as_u64()
                .ok_or_else(|| Failure::new("EINVAL", "invalid field limit"))?,
        }
        .clamp(1, MAX_LIMIT) as usize;
        let text = text.strip_prefix("./").unwrap_or(text);
        let corpus = self.shared.corpus.read().unwrap();
        let (scope, rest) = scope(&corpus, text);
        self.focus(&corpus, scope)?;
        let complete = {
            let queue = self.shared.queue.lock().unwrap();
            queue.pending.is_empty() && queue.busy == 0
        };
        let found = if rest.is_empty() {
            children(&corpus, scope, limit)
                .into_iter()
                .map(|index| (index, false))
                .collect()
        } else {
            rank(&corpus, scope, rest, limit)
        };
        let pattern = Pattern::parse(rest, CaseMatching::Ignore, Normalization::Smart);
        let mut matcher = Matcher::new(Config::DEFAULT.match_paths());
        let matches: Vec<Value> = found
            .into_iter()
            .map(|(index, by_name)| {
                let entry = &corpus.entries[index as usize];
                let path = corpus.path(index);
                let marks = marks(&corpus, &path, scope, &pattern, by_name, &mut matcher);
                if marks.is_empty() {
                    json!({ "path": path, "dir": entry.dir })
                } else {
                    json!({ "path": path, "dir": entry.dir, "marks": marks })
                }
            })
            .collect();
        Ok(json!({
            "matches": matches,
            "scanned": corpus.entries.len(),
            "complete": complete,
            "truncated": corpus.truncated,
        }))
    }

    /// Reads `scope`'s part of the tree before the rest, and a deferred `scope` at all (starting walkers when the walk
    /// was over); `ROOT` leaves the walk in its own order.
    fn focus(&self, corpus: &Corpus, scope: u32) -> Result<(), Failure> {
        let mut queue = self.shared.queue.lock().unwrap();
        let focus = (scope != ROOT).then_some(scope);
        if queue.focus != focus {
            queue.focus = focus;
            let mut pending = std::mem::take(&mut queue.pending).into_vec();
            for item in &mut pending {
                item.focused = focus.is_some_and(|focus| corpus.below(item.dir, focus));
            }
            queue.pending = BinaryHeap::from(pending);
        }
        if let Some(ignores) = queue.deferred.remove(&scope) {
            let cost = u32::from(corpus.entries[scope as usize].cost);
            queue.push(corpus, scope, cost, ignores);
            if queue.walkers == 0 {
                spawn_walkers(&self.shared, &mut queue, 1)?;
            }
            self.shared.wake.notify_all();
        }
        Ok(())
    }
}

/// The UTF-16 offsets into `path` of the characters the query matched, for highlighting: the folder it named (`scope`,
/// with its `/`), then the rest's match, in the entry's name when its name ranked it (`by_name`), else in its path
/// below the folder.
fn marks(
    corpus: &Corpus,
    path: &str,
    scope: u32,
    pattern: &Pattern,
    by_name: bool,
    matcher: &mut Matcher,
) -> Vec<u32> {
    let chars: Vec<char> = path.chars().collect();
    let below = if scope == ROOT {
        0
    } else {
        corpus.path(scope).chars().count() + 1
    };
    let mut found: Vec<u32> = (0..below as u32).collect();
    let name = chars
        .iter()
        .rposition(|char| *char == '/')
        .map_or(0, |slash| slash + 1);
    let (start, atom) = match pattern.atoms.as_slice() {
        [atom] if by_name => (name.max(below), Some(atom)),
        _ => (below, None),
    };
    let haystack = Utf32Str::Unicode(&chars[start..]);
    // Positions only: an entry that does not match (the query changed meanwhile) has none.
    let mut matched = Vec::new();
    match atom {
        Some(atom) => {
            atom.indices(haystack, matcher, &mut matched);
        }
        None => {
            pattern.indices(haystack, matcher, &mut matched);
        }
    }
    found.extend(matched.into_iter().map(|index| index + start as u32));
    found.sort_unstable();
    found.dedup();
    // Character positions to UTF-16 offsets, as the client's strings count.
    let mut offsets = Vec::with_capacity(chars.len());
    let mut offset = 0;
    for char in &chars {
        offsets.push(offset);
        offset += char.len_utf16() as u32;
    }
    found
        .into_iter()
        .filter_map(|index| offsets.get(index as usize).copied())
        .collect()
}

/// The directory a query names before its last `/`, segment by segment (each exactly, else in any case), and the rest
/// of the query below it. Segments not found yet stay in the rest (`ROOT` and the whole query when none is found).
fn scope<'a>(corpus: &Corpus, text: &'a str) -> (u32, &'a str) {
    let Some(slash) = text.rfind('/') else {
        return (ROOT, text);
    };
    let mut at = ROOT;
    let mut rest = text;
    for segment in text[..slash].split('/') {
        if segment.is_empty() {
            break;
        }
        let mut folded = None;
        let mut exact = None;
        for (index, entry) in corpus.entries.iter().enumerate() {
            if entry.parent != at || !entry.dir {
                continue;
            }
            let name = corpus.name(index as u32);
            if name == segment {
                exact = Some(index as u32);
                break;
            }
            if folded.is_none() && name.eq_ignore_ascii_case(segment) {
                folded = Some(index as u32);
            }
        }
        let Some(found) = exact.or(folded) else {
            break;
        };
        at = found;
        rest = rest[segment.len()..].trim_start_matches('/');
    }
    (at, rest)
}

/// The entries of directory `scope`: directories first, hidden names last, then by name.
fn children(corpus: &Corpus, scope: u32, limit: usize) -> Vec<u32> {
    let mut found: Vec<u32> = (0..corpus.entries.len() as u32)
        .filter(|index| corpus.entries[*index as usize].parent == scope)
        .collect();
    found.sort_by_cached_key(|index| {
        let name = corpus.name(*index);
        (
            !corpus.entries[*index as usize].dir,
            name.starts_with('.'),
            name.to_lowercase(),
        )
    });
    found.truncate(limit);
    found
}

/// A ranked candidate; the smallest is the best: the highest score, then the cheapest, then by name and walk order.
#[derive(Clone, Copy)]
struct Ranked<'a> {
    score: u32,
    cost: u8,
    name: &'a str,
    index: u32,
}

impl Ranked<'_> {
    fn key(&self) -> (std::cmp::Reverse<u32>, u8, &str, u32) {
        (
            std::cmp::Reverse(self.score),
            self.cost,
            self.name,
            self.index,
        )
    }
}

impl PartialEq for Ranked<'_> {
    fn eq(&self, other: &Self) -> bool {
        self.key() == other.key()
    }
}

impl Eq for Ranked<'_> {}

impl PartialOrd for Ranked<'_> {
    fn partial_cmp(&self, other: &Self) -> Option<Order> {
        Some(self.cmp(other))
    }
}

impl Ord for Ranked<'_> {
    fn cmp(&self, other: &Self) -> Order {
        self.key().cmp(&other.key())
    }
}

/// The best `limit` candidates, and the cheapest folder named as the query.
struct Best<'a> {
    top: BinaryHeap<Ranked<'a>>,
    folder: Option<Ranked<'a>>,
    limit: usize,
}

impl<'a> Best<'a> {
    fn offer(&mut self, candidate: Ranked<'a>) {
        if self.top.len() < self.limit {
            self.top.push(candidate);
        } else if let Some(mut worst) = self.top.peek_mut()
            && candidate < *worst
        {
            *worst = candidate;
        }
    }

    /// `candidate` is a top-tier folder (`top`), so the best such folder is kept: the shallowest.
    fn offer_folder(&mut self, candidate: Ranked<'a>) {
        if self.folder.is_none_or(|folder| candidate < folder) {
            self.folder = Some(candidate);
        }
    }

    /// The best first, each with whether its own name ranked it (a tier above the path's score).
    fn into_sorted(mut self) -> Vec<(u32, bool)> {
        if let Some(folder) = self.folder {
            self.top.retain(|candidate| candidate.index != folder.index);
            self.offer(folder);
        }
        self.top
            .into_sorted_vec()
            .into_iter()
            .map(|candidate| (candidate.index, candidate.score >= TIER))
            .collect()
    }
}

/// A query prepared for ranking.
struct Query<'a> {
    pattern: &'a Pattern,
    /// Names count for one plain fuzzy word; a query with a `/` is about paths.
    name: Option<Name<'a>>,
    /// The words as lower-case ASCII bytes when all are plain fuzzy ASCII words: the walk-order pass then decides which
    /// entries match, else nucleo scores every entry.
    words: Option<Vec<Vec<u8>>>,
}

/// The word names are matched against.
struct Name<'a> {
    atom: &'a Atom,
    /// The word in lower case, for the names that start with it.
    folded: String,
    /// Its length: a name (or a name's stem) of this length that matches is the word itself.
    length: usize,
    /// The score of a name that matches well: `GOOD_NAME` (a folder's `GOOD_FOLDER_NAME`) of the word matched
    /// against itself.
    good: u32,
    good_folder: u32,
}

impl<'a> Query<'a> {
    fn new(pattern: &'a Pattern, text: &str) -> Self {
        let plain = |atom: &Atom| atom.kind == AtomKind::Fuzzy && !atom.negative;
        let name = match pattern.atoms.as_slice() {
            [atom] if plain(atom) && !text.contains('/') => {
                let mut matcher = Matcher::new(Config::DEFAULT.match_paths());
                let perfect = u32::from(atom.score(atom.needle_text(), &mut matcher).unwrap_or(0));
                Some(Name {
                    atom,
                    folded: atom
                        .needle_text()
                        .chars()
                        .flat_map(char::to_lowercase)
                        .collect(),
                    length: atom.needle_text().len(),
                    good: perfect * GOOD_NAME.0 / GOOD_NAME.1,
                    good_folder: perfect * GOOD_FOLDER_NAME.0 / GOOD_FOLDER_NAME.1,
                })
            }
            _ => None,
        };
        // No words (only spaces): nucleo matches every entry.
        let words = if pattern.atoms.is_empty() {
            None
        } else {
            pattern
                .atoms
                .iter()
                .map(|atom| {
                    let needle = atom.needle_text();
                    (plain(atom) && needle.is_ascii() && needle.len() < usize::from(OUT)).then(
                        || {
                            needle
                                .chars()
                                .map(|char| char.to_ascii_lowercase() as u8)
                                .collect()
                        },
                    )
                })
                .collect()
        };
        Query {
            pattern,
            name,
            words,
        }
    }
}

/// How an entry's own name matches the query's word.
enum Named {
    /// The name, or its stem before the extension, is the word.
    Exact,
    /// The name starts with the word, in any case.
    Starts,
    /// At least `Name::good`.
    Good(u32),
    Weak(u32),
    No,
}

impl Name<'_> {
    fn of(&self, name: &str, buffer: &mut Vec<char>, dir: bool, matcher: &mut Matcher) -> Named {
        let text = Utf32Str::new(name, buffer);
        let Some(score) = self.atom.score(text, matcher).map(u32::from) else {
            return Named::No;
        };
        let stem = stem(text);
        if text.len() == self.length
            || (stem.len() == self.length && self.atom.score(stem, matcher).is_some())
        {
            Named::Exact
        } else if starts_folded(name, &self.folded) {
            Named::Starts
        } else if score >= if dir { self.good_folder } else { self.good } {
            Named::Good(score)
        } else {
            Named::Weak(score)
        }
    }
}

/// Whether `name` starts with `folded` (lower case) in any case.
fn starts_folded(name: &str, folded: &str) -> bool {
    let mut name = name.chars().flat_map(char::to_lowercase);
    folded.chars().all(|char| name.next() == Some(char))
}

/// The score of a top-tier entry at `cost`: the shallower first, then a name that is the word (`exact`) before one
/// that starts with it.
fn top(cost: u8, exact: bool) -> u32 {
    EXACT - 2 * u32::from(cost) + u32::from(exact)
}

/// Progress of an entry outside the scope.
const OUT: u8 = u8::MAX;

/// The best `limit` entries below `scope` for `text`, best first, each with whether its own name ranked it.
fn rank(corpus: &Corpus, scope: u32, text: &str, limit: usize) -> Vec<(u32, bool)> {
    let pattern = Pattern::parse(text, CaseMatching::Ignore, Normalization::Smart);
    let query = Query::new(&pattern, text);
    let mut matcher = Matcher::new(Config::DEFAULT.match_paths());
    let mut best = Best {
        top: BinaryHeap::new(),
        folder: None,
        limit,
    };
    let mut path = String::new();
    let mut buffer = Vec::new();
    let mut name_buffer = Vec::new();
    let count = query.words.as_ref().map_or(0, Vec::len);
    // Per entry and word: how many of the word's characters its path (below the scope) holds in order, `OUT` outside.
    let mut progress = vec![OUT; corpus.entries.len() * count];
    for index in 0..corpus.entries.len() as u32 {
        let entry = &corpus.entries[index as usize];
        let name = corpus.name(index);
        let mut inherited = false;
        if let Some(words) = &query.words {
            let at = index as usize * count;
            let from = entry.parent as usize * count;
            if entry.parent == scope {
                for (word, slot) in words.iter().zip(&mut progress[at..at + count]) {
                    *slot = advance(0, name, word);
                }
            } else if entry.parent == ROOT || progress[from] == OUT {
                continue;
            } else {
                let (before, after) = progress.split_at_mut(at);
                let parent = &before[from..from + count];
                for ((word, slot), done) in words.iter().zip(&mut after[..count]).zip(parent) {
                    *slot = advance(advance(*done, "/", word), name, word);
                }
                // The parent's path holds the whole query already.
                inherited = words
                    .iter()
                    .zip(parent)
                    .all(|(word, done)| usize::from(*done) == word.len());
            }
            let matched = words
                .iter()
                .zip(&progress[at..at + count])
                .all(|(word, done)| usize::from(*done) == word.len());
            if !matched {
                continue;
            }
        } else if !(scope == ROOT || corpus.below(entry.parent, scope)) {
            continue;
        }
        let mut candidate = Ranked {
            score: 0,
            cost: entry.cost,
            name,
            index,
        };
        if !inherited {
            corpus.path_into(index, scope, &mut path);
            let Some(score) = query
                .pattern
                .score(Utf32Str::new(&path, &mut buffer), &mut matcher)
            else {
                continue;
            };
            candidate.score = score;
        }
        let named = match &query.name {
            Some(word) => word.of(name, &mut name_buffer, entry.dir, &mut matcher),
            None => Named::No,
        };
        match named {
            // One folder of the word's name rises (the cheapest): more of them would push out the files named so. The
            // others keep their path's score.
            Named::Exact | Named::Starts if entry.dir => best.offer_folder(Ranked {
                score: top(entry.cost, matches!(named, Named::Exact)),
                ..candidate
            }),
            Named::Exact => candidate.score = top(entry.cost, true),
            Named::Starts => candidate.score = top(entry.cost, false),
            Named::Good(score) => candidate.score = TIER + score,
            Named::Weak(score) if !entry.dir && !inherited => {
                candidate.score = candidate.score.max(score + NAME_MATCH)
            }
            _ => {}
        }
        if !inherited || candidate.score >= TIER {
            best.offer(candidate);
        }
    }
    best.into_sorted()
}

/// `done` characters of the lower-case ASCII `word` matched in order, advanced over `text` in any case.
fn advance(done: u8, text: &str, word: &[u8]) -> u8 {
    let mut done = usize::from(done);
    for byte in text.bytes() {
        if done == word.len() {
            break;
        }
        if byte.to_ascii_lowercase() == word[done] {
            done += 1;
        }
    }
    done as u8
}

/// `name` before its extension (`README.md`: `README`); a leading dot starts no extension.
fn stem(name: Utf32Str<'_>) -> Utf32Str<'_> {
    let dot = name.chars().skip(1).position(|char| char == '.');
    dot.map_or(name, |dot| name.slice(..dot + 1))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicU64;
    use std::time::{Duration, Instant};

    struct Tree(PathBuf);

    impl Tree {
        fn new(files: &[&str]) -> Tree {
            static NEXT: AtomicU64 = AtomicU64::new(0);
            let root = std::env::temp_dir().join(format!(
                "pi-env-search-{}-{}",
                std::process::id(),
                NEXT.fetch_add(1, Ordering::Relaxed)
            ));
            let tree = Tree(root);
            for file in files {
                tree.write(file, "");
            }
            tree
        }

        fn write(&self, path: &str, content: &str) {
            let path = self.0.join(path);
            if path.to_string_lossy().ends_with('/') {
                fs::create_dir_all(&path).unwrap();
                return;
            }
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, content).unwrap();
        }

        /// One walker, so the order of reads is the queue's.
        fn open(&self, options: Value) -> Search {
            let search = start(self.0.clone(), super::options(&options).unwrap(), 1).unwrap();
            settle(&search);
            search
        }
    }

    impl Drop for Tree {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn settle(search: &Search) {
        let started = Instant::now();
        while search.shared.queue.lock().unwrap().walkers > 0 {
            assert!(started.elapsed() < Duration::from_secs(10));
            thread::sleep(Duration::from_millis(1));
        }
    }

    /// The matched characters of each result, in brackets.
    fn marked(search: &Search, query: &str, limit: u64) -> Vec<String> {
        let result = search
            .query(&json!({ "query": query, "limit": limit }))
            .unwrap();
        result["matches"]
            .as_array()
            .unwrap()
            .iter()
            .map(|entry| {
                let marks: Vec<u64> = entry["marks"]
                    .as_array()
                    .map(|marks| marks.iter().map(|mark| mark.as_u64().unwrap()).collect())
                    .unwrap_or_default();
                let mut text = String::new();
                let mut offset = 0;
                for char in entry["path"].as_str().unwrap().chars() {
                    if marks.contains(&offset) {
                        text.push('[');
                        text.push(char);
                        text.push(']');
                    } else {
                        text.push(char);
                    }
                    offset += char.len_utf16() as u64;
                }
                text
            })
            .collect()
    }

    fn paths(search: &Search, query: &str, limit: u64) -> Vec<String> {
        let result = search
            .query(&json!({ "query": query, "limit": limit }))
            .unwrap();
        result["matches"]
            .as_array()
            .unwrap()
            .iter()
            .map(|entry| {
                let path = entry["path"].as_str().unwrap();
                if entry["dir"].as_bool().unwrap() {
                    format!("{path}/")
                } else {
                    path.to_string()
                }
            })
            .collect()
    }

    #[test]
    fn an_exact_folder_name_comes_first_then_file_names() {
        let tree = Tree::new(&[
            ".cache/x/Development-notes/a",
            "Development/pi/README.md",
            "Development/pi/DEVELOPMENT.md",
            "Documents/devel.txt",
        ]);
        let search = tree.open(json!({}));
        let found = paths(&search, "Development", 3);
        assert_eq!(found[0], "Development/");
        assert_eq!(found[1], "Development/pi/DEVELOPMENT.md");
    }

    #[test]
    fn a_shallow_name_starting_with_the_query_comes_before_deeper_ones_named_so() {
        let tree = Tree::new(&[
            "Development/pi/apps/p2/DEV.md",
            "Development/other/src/dev.js",
            "Documents/notes.txt",
        ]);
        let search = tree.open(json!({}));
        assert_eq!(
            paths(&search, "Dev", 3),
            [
                "Development/",
                "Development/other/src/dev.js",
                "Development/pi/apps/p2/DEV.md"
            ]
        );
    }

    #[test]
    fn at_the_same_depth_a_name_that_is_the_query_comes_before_one_starting_with_it() {
        let tree = Tree::new(&["src/indexer.ts", "src/index.ts", "src/zindex.ts"]);
        let search = tree.open(json!({}));
        assert_eq!(
            paths(&search, "index", 2),
            ["src/index.ts", "src/indexer.ts"]
        );
    }

    #[test]
    fn file_names_outrank_many_folders_of_the_same_name() {
        let mut files = vec!["feature/src/ChatViewModel.kt", "viewmodel/build.gradle"];
        let folders: Vec<String> = (0..40).map(|i| format!("parent-{i}/viewmodel/")).collect();
        files.extend(folders.iter().map(String::as_str));
        let tree = Tree::new(&files);
        let search = tree.open(json!({}));
        let found = paths(&search, "ViewModel", 2);
        assert_eq!(found, ["viewmodel/", "feature/src/ChatViewModel.kt"]);
        assert_eq!(paths(&search, "VM", 1), ["feature/src/ChatViewModel.kt"]);
    }

    #[test]
    fn names_the_query_is_scattered_over_rank_by_their_path() {
        let tree = Tree::new(&["Photos/database/DataModelVersion.plist", "Development/pi/x"]);
        let search = tree.open(json!({}));
        assert_eq!(paths(&search, "devpi", 1), ["Development/pi/"]);
    }

    #[test]
    fn descendants_of_a_matching_folder_rank_by_their_own_name() {
        let tree = Tree::new(&[
            "Development/a/b/c.txt",
            "Development/a/notes.md",
            "deep/x/y/README",
            "docs/README.md",
            "Development/a/development-notes.md",
        ]);
        let search = tree.open(json!({}));
        assert_eq!(
            paths(&search, "Development", 10),
            ["Development/", "Development/a/development-notes.md"]
        );
        assert_eq!(
            paths(&search, "readme", 10),
            ["docs/README.md", "deep/x/y/README"]
        );
    }

    #[test]
    fn a_folder_whose_name_matches_well_ranks_with_such_files() {
        let tree = Tree::new(&["p2/docs/plugin-hooks.md", "p2/plugins/x/worker.ts"]);
        let search = tree.open(json!({}));
        assert_eq!(paths(&search, "p2/plug", 1), ["p2/plugins/"]);
    }

    #[test]
    fn a_named_directory_scopes_the_query_and_lists_its_entries() {
        let tree = Tree::new(&[
            "Development/pi/packages/tui/src/index.ts",
            "Development/pi/README.md",
            "Development/other/packages/x.ts",
            "packages/root.ts",
            "Development/.hidden",
        ]);
        let search = tree.open(json!({}));
        assert_eq!(
            paths(&search, "Development/", 10),
            [
                "Development/other/",
                "Development/pi/",
                "Development/.hidden"
            ]
        );
        assert_eq!(
            paths(&search, "development/pi/pack", 1),
            ["Development/pi/packages/"]
        );
        // No directory of that name: the whole path is matched.
        assert_eq!(
            paths(&search, "dev/pi/readme", 1),
            ["Development/pi/README.md"]
        );
        // A directory found, the next segment not: the rest is matched below the one found.
        assert_eq!(
            paths(&search, "Development/pi/pkgs/tui", 1),
            ["Development/pi/packages/tui/"]
        );
        assert_eq!(paths(&search, "", 2), ["Development/", "packages/"]);
    }

    #[test]
    fn marks_the_matched_characters_in_utf16_offsets() {
        let tree = Tree::new(&[
            "src/ChatViewModel.kt",
            "Développement/pi/x.md",
            "docs/a/notes.md",
            "a😀b/y.md",
        ]);
        let search = tree.open(json!({}));
        // Ranked by its name: the name's characters.
        assert_eq!(marked(&search, "vm", 1), ["src/Chat[V]iew[M]odel.kt"]);
        // A path query: the path's characters; the named folder is matched whole.
        assert_eq!(marked(&search, "dpx", 1), ["[D]éveloppement/[p]i/[x].md"]);
        // Offsets count UTF-16 units: the emoji takes two.
        assert_eq!(marked(&search, "by", 1), ["a😀[b]/[y].md"]);
        assert_eq!(
            marked(&search, "docs/nts", 1),
            ["[d][o][c][s][/]a/[n]o[t]e[s].md"]
        );
        assert_eq!(marked(&search, "docs/", 1), ["[d][o][c][s][/]a"]);
    }

    #[test]
    fn deferred_directories_are_read_once_a_query_names_them() {
        let tree = Tree::new(&[
            "node_modules/left-pad/index.js",
            "App.app/Contents/x",
            "src/a.ts",
        ]);
        let search = tree.open(json!({ "defer": ["node_modules", "*.app"] }));
        assert_eq!(paths(&search, "index", 5), Vec::<String>::new());
        assert_eq!(paths(&search, "node", 5), ["node_modules/"]);
        // Naming it reads it; the walk was over, so a walker starts again.
        paths(&search, "node_modules/", 5);
        settle(&search);
        assert_eq!(
            paths(&search, "node_modules/", 5),
            ["node_modules/left-pad/"]
        );
        assert_eq!(
            paths(&search, "index", 5),
            ["node_modules/left-pad/index.js"]
        );
        assert_eq!(paths(&search, "Contents", 5), Vec::<String>::new());
    }

    #[test]
    fn hidden_directories_are_read_after_deeper_visible_ones() {
        let tree = Tree::new(&[".cache/a/b/c", "x/y/z/w"]);
        let search = tree.open(json!({ "maxEntries": 5 }));
        let corpus = search.shared.corpus.read().unwrap();
        let listed: Vec<String> = (0..corpus.entries.len() as u32)
            .map(|index| corpus.path(index))
            .collect();
        assert!(corpus.truncated);
        assert!(listed.contains(&"x/y/z".to_string()), "{listed:?}");
        assert!(!listed.contains(&".cache/a/b".to_string()), "{listed:?}");
    }

    #[test]
    fn skips_what_git_ignores_only_in_work_trees() {
        let tree = Tree::new(&["keep.txt", "out/x.js", "sub/drop.log", "sub/keep.log"]);
        tree.write(".gitignore", "out/\n*.log\n");
        tree.write("sub/.gitignore", "!keep.log\n");
        let search = tree.open(json!({}));
        assert_eq!(paths(&search, "x.js", 5), ["out/x.js"]);
        tree.write(".git/HEAD", "ref: refs/heads/main\n");
        let search = tree.open(json!({}));
        assert!(paths(&search, "x.js", 5).is_empty());
        assert_eq!(paths(&search, "log", 5), ["sub/keep.log"]);
        assert!(paths(&search, "HEAD", 5).is_empty());
        // A subdirectory of a work tree applies the rules of its parents.
        let sub = start(tree.0.join("sub"), options(&json!({})).unwrap(), 1).unwrap();
        settle(&sub);
        assert_eq!(paths(&sub, "log", 5), ["keep.log"]);
    }

    #[test]
    fn fails_on_missing_roots_and_files() {
        let tree = Tree::new(&["file"]);
        let missing = open(&json!({ "path": tree.0.join("missing").to_string_lossy() }));
        assert_eq!(missing.err().unwrap().code, "ENOENT");
        let file = open(&json!({ "path": tree.0.join("file").to_string_lossy() }));
        assert_eq!(file.err().unwrap().code, "ENOTDIR");
    }
}
