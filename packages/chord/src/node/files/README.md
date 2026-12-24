# files

Chord's file watcher (design §21 "Loading plugins and the reload loop"; decision "One file watcher: changed is what
differs from what runs"): what is on disk under some trees and directories, kept current by `fs.watch` events that only
say "look again", and compared by content where someone needs it. The plugins component (`../plugins/`) computes its
marks on it; apps take it from `@earendil-works/chord/files` (Pi Roam's config reader watches its config folders with a
watcher of its own and reads through its limiter, `reads`). `flushDir(path)` (`flush-dir.ts`), beside it, puts a directory's list of names on
disk: a file just created, renamed or linked there survives a power loss. Node-only.

## Use

```ts
const files = new FileWatcher({
  changed: ({ content, entries }) => compare(content, entries),   // after each committed scan with a change
  failed: (error) => report(error),                                // watching failed (once): sweeps still scan
  unread: (paths, error) => report(paths, error),                  // no descriptor to see these: what was seen stays
});
files.watchTree("/app/plugins");          // a directory and everything under it, node_modules and .git aside
files.watchDirectory("/app/src/v1");      // a directory's own entries (a recorded file's directory)
files.want("/app/plugins/notes/web.ts");  // keep its content's hash (held: one release per want)
await files.scannedOver("/app/plugins", ctx);   // a target covering the path had its first scan
await files.listed("/app/plugins/notes", ctx);  // the directory is listed in the layout
files.state("/app/plugins/notes/web.ts"); // { kind: "file", hash } | { kind: "link", target } | gone | other
files.layout();                           // { names: dir → names (undefined: not listed), links: link → { target } }
await files.rescan([{ kind: "tree", path: "/app/plugins/notes" }], ctx); // a scan of those parts, after the call
await files.reread(["/app/plugins/a/package.json"], ctx); // their own entries, read whatever their stamps: those read
files.skip(new Set(["/app/plugins/notes/test"])); // parents' entries; no tree lists, watches or keeps what's beneath
await files.sweep(ctx);                   // a scan of every target that started after the call, stat first
await files.verify(ctx);                  // the same, every wanted file read whatever its stamp
files.close();
```

## How it works

- **What a target covers** (`file-targets.ts`): a tree is a directory and everything under it but what lies in
  `node_modules` or `.git`, and what lies beneath a directory skipped (`skip`: the plugins' tests; the directory itself
  stays its parent's entry); a directory target is itself and its own entries. Targets may overlap (a record's
  directory inside a root). No listing names `node_modules` or `.git`, so every target lists a directory alike.
- **A scan** (`file-scan.ts`) lists and stats what its targets cover (through `content-reads.ts`' limiter, at most 8
  calls at once), each path once, at the deepest listing a target asks for (a directory a tree covers is listed as part
  of the tree, whichever target asked). It reads a wanted file only when its stamp changed, when it has no hash yet, or
  while it is racy: its modification time was within 5 s of the moment its hash was taken (a rewrite of the same size
  can keep the stamp: measured on Windows and on Linux), so it is read again by every scan until it is older. A verify
  reads every wanted file whatever its stamp. Unwanted files are never read; every link's target is (builds resolve
  through links). A scan observes without changing anything: a directory's names are what is still there after its
  entries were seen (one gone between the listing and its stat is left out; one whose stat had no answer stays, so a
  later listing without it removes it), and a directory gone takes with it what this scan saw beneath it too, once every
  visit ended (a target's own visit, its read still pending, can see a directory its parent's listing then lacks: the
  listing's word wins whatever order the reads come back in). Each path's depth and each target's covering tree are
  found by key, and a listing's differences through a set: a scan's work is linear in what it sees. A call that finds no
  descriptor (EMFILE, ENFILE) is no answer: what was seen there stays, a path never seen is not known yet (never
  absent), the next scan looks again, and the path is reported.
- **The snapshot** (`file-snapshot.ts`): every entry under the targets with its kind and stamp (device, inode, size,
  modification time in nanoseconds), each link's target, each listed directory's names, and for a wanted file the hash
  of its bytes. A commit applies what a scan saw for the paths its targets still cover, settles the wanted paths with
  the wants as they are then (a hash released meanwhile is dropped; a file wanted meanwhile that the scan saw unwanted
  is read by the next scan, and only such a file), and reports the wanted paths whose state changed and the entries that
  came or went where a target had been scanned before (a directory replaced in its place, and one listed for the first
  time, among them). A path is gone only where a scanned directory's listing lacks it, or where a target's own entry on
  its way was seen gone. The layout holds every directory seen with its names (`undefined` while no target lists it: a
  directory target's own subdirectories, one whose lister was let go of, or a listing without an answer yet) and every
  link's target; it is replaced whole by a commit that changes it, so a reader (a build's start) keeps what was there at
  its moment. A names set and a link's target object stay the same object until they change, so two layouts tell by
  identity whether anything was committed there between them, a change undone included.
- **Scans** (`file-watcher.ts`): one at a time over every target asked for and still held, and the parts of what they
  cover a rescan asked for. An event asks for a rescan of the targets it concerns, after 50 ms (Windows sends two events
  per write; a burst is one scan); events naming a part in `node_modules` or `.git`, or a path a tree skips, concern no
  tree. A sweep, a verify or a rescan asks for a scan now and waits until one that started after the call committed; its
  changes are reported before its waiters go on. A rescan scans the parts it is given (a subtree, a directory's entries,
  an entry alone), never the trees covering them; a held directory target is scanned alone, not through a tree, and a
  newly wanted file through its directory's entries. A reread reads the entries of the wanted paths it is given whatever
  their stamps, and answers which of them its scan (also asked for by other callers) read or found absent; one whose
  read finds no descriptor is not among them. A caller already aborted asks for nothing; one that stops waiting does not
  stop the scan (other callers and events share it). Every event, of any kind and with any name or none (an overflow),
  only asks to look again: event kinds are never trusted (Windows reports a read as a change of its last access time;
  libuv's fix is in no release Node 24 or 26 ships).
- **How it watches:** Windows and macOS: one recursive watch per tree (on Windows a watch on a directory keeps its
  ancestors from being renamed, so per-directory watches made plugin folders impossible to rename; one at the tree's top
  leaves everything inside it renamable). Linux and Android: one watch per directory of a tree, made right before a scan
  lists the directory and closed once no target wants it (Node's recursive watch there walks `node_modules` too and adds
  its watches asynchronously). A directory target: one watch on it. Every existing ancestor of a target is watched
  alone, so a target removed, moved or made again is seen. What a target's first scan needs is watched before that scan
  lists anything (its ancestors, a recursive watch), so a change before a watch is in the listing and one after it an
  event: a watch made that way asks for no rescan. A watch on a directory gone, replaced, or named by an event is made
  anew by the reconciliation after a scan (a directory made again at once can keep its inode and birth time), and such a
  watch asks for another scan of what it serves. On macOS every batch of watches made, either way, is followed by one
  more scan 500 ms later (the FSEvents stream goes live after `fs.watch` returns, dropping what changes meanwhile). A
  watch skipped (its directory gone, no access) asks for nothing. A watch that cannot be made or errs for want of
  resources (EMFILE, ENFILE, ENOSPC) is reported once and every watch stops: sweeps and verifies still see everything,
  events no longer come. On Windows the ancestors of every tree and watched directory cannot be renamed while the
  watcher runs; anything inside a tree can, but not at the moment a scan lists it or reads a file in it (Windows refuses
  to rename a directory while it or a file in it is open: a retry succeeds).

## Inside the directory

`index.ts` (the export), `content-reads.ts` (the limiter and the non-blocking reads: contents hashed in 64 KiB steps,
listings, stats, link targets, discovery's calls), `file-targets.ts` (what a target covers), `file-scan.ts` (one scan:
what it saw, to commit), `file-snapshot.ts` (the entries, the layout, a commit), `file-watcher.ts` (the targets, the
watches, the scans and their waiters).
