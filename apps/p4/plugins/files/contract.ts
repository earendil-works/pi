// Files (target §4, "Calls naming another thing"): a person's view of one machine's files from a workspace, the whole
// machine but Pi's own data folder. `Files { workspace, machine }` answers the machine's home folder, what a path
// names, a folder's entries a page at a time (folders first, then by name), a text file's content, and a download's
// address: the download route streams a file's bytes, with ranges. For a person with Use on the machine there (the
// machine rule), live: no Files kind, no ticks of its own. Data only: every facet imports it, and `/v1` promises it.

import {
	arr,
	bool,
	type EpochMs,
	FolderPath,
	int,
	lit,
	type MachineId,
	method,
	obj,
	oneOf,
	opt,
	Server,
	type Static,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { filesPlugin } from "./plugin.ts";

/** A full path on a machine (POSIX: starting with `/`), a file's or a folder's, checked at the wire. */
export const FilePath = str({ min: 1, max: 4096, pattern: "^/" });

/** A machine's id as Files' params and the download route's query take it. */
export const FilesMachine = str<MachineId>({ min: 1, max: 200 });

/** What an entry is: a link is listed as itself, never followed (`info` resolves it). */
export const FileEntryKind = oneOf("file", "directory", "symlink");

/** A folder's entry, or what a path names: its name, its full path, its kind, its size in bytes and when it changed. */
export const FileEntry = obj({
	name: str(),
	path: str(),
	kind: FileEntryKind,
	size: int({ min: 0 }),
	modified: int<EpochMs>({ min: 0 }),
});

/** A folder's entry (see `FileEntry`). */
export type FileEntry = Static<typeof FileEntry>;

/** An entry's place in a folder's order (folders first, then by name in byte order): where the next page starts. */
export const FilesCursor = obj({ folder: bool(), name: str({ max: 4096 }) });

/** An entry's place in a folder's order (see `FilesCursor`). */
export type FilesCursor = Static<typeof FilesCursor>;

/** One page of a folder's entries; `next` (absent at the end) is what `after` takes for the next page. */
export const FilesPage = obj({ entries: arr(FileEntry), next: opt(FilesCursor) });

/** One page of a folder's entries (see `FilesPage`). */
export type FilesPage = Static<typeof FilesPage>;

/** A file's content: its text (at most `FILES_TEXT_MAX` bytes of UTF-8), or only its size (it must be downloaded). */
export const FileContent = union([
	obj({ kind: lit("text"), text: str(), size: int({ min: 0 }) }),
	obj({ kind: lit("download"), size: int({ min: 0 }) }),
]);

/** A file's content (see `FileContent`). */
export type FileContent = Static<typeof FileContent>;

/** The most bytes `read` answers as text: past it, a file is downloaded. */
export const FILES_TEXT_MAX = 1024 * 1024;

/** How many entries one page of `entries` holds. */
export const FILES_PAGE = 200;

/**
 * One machine's files as a person reaches them from `workspace`: for a person with Use on `machine` there, live (Use
 * withdrawn ends the hold), else denied with the machine rule's message. Every path is placed first: full, resolved
 * through links, never at or below Pi's data folder. `/v1` re-exports it.
 */
export const Files = filesPlugin.remote("files", {
	version: 1,
	params: { workspace: WorkspaceId, machine: FilesMachine },
	hostAddress: () => Server(),
	// An admitted person's admission carries no data.
	admission: obj({}),
	state: {},
	methods: {
		/** The machine's home folder, resolved. */
		home: method(obj({}), FolderPath),
		/** What `path` names, resolved through links (never `symlink`). */
		info: method(obj({ path: FilePath }), FileEntry),
		/** Folder `path`'s entries after `after` (else from the start), `FILES_PAGE` at most, folders first, by name. */
		entries: method(obj({ path: FilePath, after: opt(FilesCursor) }), FilesPage),
		/** File `path`'s content: its text when it is UTF-8 of at most `FILES_TEXT_MAX` bytes, else only its size. */
		read: method(obj({ path: FilePath }), FileContent),
		/**
		 * Where a browser downloads file `path` from: its download address (`downloadPath`), signed in as the calling
		 * sign-in for one use within 60 s, for that file only (a link carries no bearer token).
		 */
		download: method(obj({ path: FilePath }), obj({ url: str() })),
	},
});

/** The download route's path: below it, the file's workspace and machine, then its full path's names. */
export const DOWNLOAD_PATH = filesPlugin.route("download");

/**
 * The download route's address of file `path` (full) of `machine` from `workspace`: the target is in the path, so a
 * single-use sign-in for the address is one for that file only.
 */
export function downloadPath(workspace: WorkspaceId, machine: MachineId, path: string): string {
	return [DOWNLOAD_PATH, workspace, machine, ...path.split("/").filter((name) => name !== "")]
		.map((segment, at) => (at === 0 ? segment : encodeURIComponent(segment)))
		.join("/");
}
