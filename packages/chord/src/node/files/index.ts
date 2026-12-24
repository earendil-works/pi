// Chord's file watcher (`@earendil-works/chord/files`, design §21; decision "The file watcher, exported"): trees and
// directories kept current by `fs.watch` events that only say "look again", wanted files compared by their contents,
// and the read limiter its calls share, for an app's own watching (Pi Roam's config reader) beside the plugins
// component's; and `flushDir`, which puts a directory's names on disk. Node-only.

export type { ContentRead, ContentReads, LinkRead, Listing, StatRead } from "./content-reads.ts";
export type { FileState } from "./file-scan.ts";
export type { FileChanges, Layout, LinkTarget } from "./file-snapshot.ts";
export type { ScanTarget } from "./file-targets.ts";
export { FileWatcher, type FileWatcherOptions } from "./file-watcher.ts";
export { flushDir } from "./flush-dir.ts";
