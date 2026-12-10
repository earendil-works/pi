// Files (target §4, "Calls naming another thing"): a person's view of one machine's files from a workspace, the whole
// machine as its connection reaches it. `Files { workspace, machine }` answers the machine's home folder, what a path
// names, a folder's entries a page at a time (folders first, then by name), the files below a folder best matching a
// query (`search`: the `file` mention type's source), a folder's entries best matching a name's start (`complete`: the
// `@` path completion's step), a text file's content, and the addresses of a download, a page and an upload (into any
// folder, or into the workspace's uploads folder for a file attached to a message: `attach`): the download route
// streams a file's bytes, with ranges; the page route shows an HTML file in a sandboxed frame; the upload route lands
// a file whole. For a person with Use on the machine there (the machine rule), live: no Files kind,
// no ticks of its own. Data only: every facet imports it, and `/v1` promises it.

import {
	arr,
	bool,
	type EpochMs,
	FolderPath,
	int,
	lit,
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
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { filesPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations-de`).
export { messages } from "./messages.ts";

/** A full path on a machine (POSIX: starting with `/`), a file's or a folder's, checked at the wire. */
export const FilePath = str({ min: 1, max: 4096, pattern: "^/" });

/**
 * A name of an entry in a folder: no `/`, `\\` or NUL, never `.` or `..` (what the routes' addresses take as a name),
 * checked at the wire.
 */
export const FileName = str({ min: 1, max: 255, pattern: "^(?!\\.\\.?$)[^/\\\\\\x00]+$" });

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

/** What a name in a folder is: nothing (confirmed absent), or an entry, a link as itself (never followed). */
export const FoundEntry = union([obj({ kind: lit("absent") }), obj({ kind: lit("present"), entry: FileEntry })]);

/** What a name in a folder is (see `FoundEntry`). */
export type FoundEntry = Static<typeof FoundEntry>;

/**
 * What a search found below a folder: the best entries first, dotted paths last unless the query is dotted (each path
 * relative to the folder, a link as a file; `score` higher for a better one), and whether the answer may miss some
 * (`partial`: a very large folder, cut by a bound or still being walked).
 */
export const FilesFound = obj({
	files: arr(obj({ path: str(), kind: oneOf("file", "directory"), score: int({ min: 0 }) })),
	partial: bool(),
});

/** What a search found (see `FilesFound`). */
export type FilesFound = Static<typeof FilesFound>;

/**
 * What a completion found in a folder: its best entries by name (dotted ones last unless the start typed is dotted,
 * then folders first, then by rank; a link as a file), and whether a bound cut the folder's read (`partial`).
 */
export const FilesCompleted = obj({
	entries: arr(obj({ name: str(), kind: oneOf("file", "directory") })),
	partial: bool(),
});

/** What a completion found (see `FilesCompleted`). */
export type FilesCompleted = Static<typeof FilesCompleted>;

/**
 * How long a download address lasts: `once`, its first request within 60 s (a save, a picture fetched whole); `hour`
 * and `day`, every request within an hour or a day (an audio or video element's ranged reads, each seek a request of
 * its own).
 */
export const DownloadLasts = oneOf("once", "hour", "day");

/** How long a download address lasts (see `DownloadLasts`). */
export type DownloadLasts = Static<typeof DownloadLasts>;

/** The most bytes `read` answers as text: past it, a file is downloaded. */
export const FILES_TEXT_MAX = 1024 * 1024;

/** How many entries one page of `entries` holds. */
export const FILES_PAGE = 200;

/**
 * One machine's files as a person reaches them from `workspace`: for a person with Use on `machine` there, live (Use
 * withdrawn ends the hold), else denied with the machine rule's message. Every path is placed first: full, resolved
 * through links. `/v1` re-exports it.
 */
export const Files = filesPlugin.remote("files", {
	// 2: `search` (ERNDL-710); 3: `complete`; 4: `page`; 5: `attach`. An older holder gets `contract_mismatch` (a page
	// from before reloads).
	version: 5,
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
		/**
		 * The files and folders below folder `folder` best matching `query` on their paths relative to it (the
		 * machine's daemon search where it has one, else the composer's ranking within the search's bounds): the
		 * `file` mention type's source.
		 */
		search: method(obj({ folder: FilePath, query: str({ max: 200 }) }), FilesFound),
		/**
		 * Folder `folder`'s entries whose names best match `prefix` (all for an empty one), read once within a bound,
		 * folders first: the `@` path completion's one step.
		 */
		complete: method(obj({ folder: FilePath, prefix: str({ max: 255, pattern: "^[^/]*$" }) }), FilesCompleted),
		/** File `path`'s content: its text when it is UTF-8 of at most `FILES_TEXT_MAX` bytes, else only its size. */
		read: method(obj({ path: FilePath }), FileContent),
		/**
		 * Where a browser downloads file `path` from: its download address (`downloadPath`), signed in as the calling
		 * sign-in for that file only (a link carries no bearer token), lasting as `lasts` says (`once` when left out).
		 */
		download: method(obj({ path: FilePath, lasts: opt(DownloadLasts) }), obj({ url: str() })),
		/**
		 * Where a frame of the page shows HTML file `path` as a static page: its page address (`pagePath`), signed in
		 * as `download`'s is, for every request within an hour (a frame loads it again when the layout moves it). The
		 * page route answers it inline under a CSP of its own: its styles and `data:` pictures shown, nothing else
		 * loaded, sandboxed (no scripts, forms, popups; an origin of its own). Refused for a file that isn't HTML
		 * (`isPage`).
		 */
		page: method(obj({ path: FilePath }), obj({ url: str() })),
		/**
		 * Where a browser sends a file to land as `name` in folder `folder` (`PUT`, the bytes as the body, at most
		 * `FILES_UPLOAD_MAX`): its upload address (`uploadPath`), signed in as the calling sign-in for one use within
		 * 60 s, for that target only. It lands whole once every byte came, replacing a file of that name.
		 */
		upload: method(obj({ folder: FilePath, name: FileName }), obj({ url: str() })),
		/**
		 * Where a browser sends a file attached to a message in the workspace (a composer's upload): the workspace's
		 * uploads folder on the machine, `UPLOADS_FOLDER/<workspace>` in its home, made when missing; the file's full
		 * path there, under a name no other upload takes (a random prefix before `name`, `<8 hex>-<name>`, `name` cut to
		 * fit the machine's longest), and its upload address as `upload` answers it.
		 */
		attach: method(obj({ name: FileName }), obj({ url: str(), path: FilePath })),
		/** What `name` in folder `folder` is, its last component not followed: absent only when the machine says so. */
		entry: method(obj({ folder: FilePath, name: FileName }), FoundEntry),
	},
});

/** The download route's path: below it, the file's workspace and machine, then its full path's names. */
export const DOWNLOAD_PATH = filesPlugin.route("download");

/** The page route's path: below it, as below the download's, the page's workspace, machine and path. */
export const PAGE_PATH = filesPlugin.route("page");

/** The upload route's path (`PUT`): below it, as below the download's, the target's workspace, machine and path. */
export const UPLOAD_PATH = filesPlugin.route("upload");

/** The uploads folders' folder in a machine's home, relative to it: one folder per workspace below it. */
export const UPLOADS_FOLDER = ".pi/p4/uploads";

/** The most bytes one upload carries: 2 GiB. */
export const FILES_UPLOAD_MAX = 2 * 1024 * 1024 * 1024;

/**
 * The download route's address of file `path` (full) of `machine` from `workspace`: the target is in the path, so a
 * sign-in for the address (`Files.download`'s URL) is one for that file only.
 */
export function downloadPath(workspace: WorkspaceId, machine: MachineId, path: string): string {
	return transferPath(DOWNLOAD_PATH, workspace, machine, path);
}

/** The page route's address of HTML file `path` (full) of `machine` from `workspace`, as `downloadPath`'s. */
export function pagePath(workspace: WorkspaceId, machine: MachineId, path: string): string {
	return transferPath(PAGE_PATH, workspace, machine, path);
}

/** The upload route's address of new file `path` (full) of `machine` from `workspace`, as `downloadPath`'s. */
export function uploadPath(workspace: WorkspaceId, machine: MachineId, path: string): string {
	return transferPath(UPLOAD_PATH, workspace, machine, path);
}

/** Route `route`'s address of file `path` of `machine` from `workspace`: each id, then each name, a segment. */
function transferPath(route: string, workspace: WorkspaceId, machine: MachineId, path: string): string {
	return [route, workspace, machine, ...path.split("/").filter((name) => name !== "")]
		.map((segment, at) => (at === 0 ? segment : encodeURIComponent(segment)))
		.join("/");
}
