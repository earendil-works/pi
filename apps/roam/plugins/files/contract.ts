// Files' contract (`@earendil-works/pi-roam/v1/files`, target §4, "Calls naming another thing"): a person's view of one
// machine's files from a workspace, the whole machine as its connection reaches it. `Files { workspace, machine }`
// shows the machine's home folder (followed), and answers what a path names, the files below a folder best matching a
// query (`search`: the `file` mention type's source), a folder's entries best matching a name's start (`complete`: the
// `@` path completion's step), a text file's content, and the addresses of a download, a page and an upload (into any
// folder, or into the workspace's uploads folder for a file attached to a message: `attach`): the download route
// streams a file's bytes, with ranges; the page route shows an HTML file in a sandboxed frame; the upload route lands a
// file whole. A folder's entries are a list of their own (`FolderListing`, one per screen: the folder read once while
// followed, read again after an upload landed in it or at `refresh`), what a shown path names a followed object
// (`FileShown`: an upload landing on it shows). A followed read that fails answers why as its value (`ReadFailure`),
// with a `refresh` to read again. For a person the machine's ticks there let in, live: one with Use reaches the whole
// machine, one with Read only the place's folders and its uploads folder (`access` says which; the server checks every
// path after following its links: `@earendil-works/pi-roam/v1/server/files`). No Files kind, no ticks of its own. The
// routes' paths are the plugin's own (`own.ts`): others get the addresses from `Files`. The MIME types file names say are a registry any plugin adds to (`FileTypes`, `fileTypes`), on the server
// (the download route's types) and on the page (the File pane's foot).

import {
	arr,
	bool,
	collect,
	type EpochMs,
	type FacetSelf,
	FolderPath,
	int,
	listOf,
	lit,
	MessageSchema,
	method,
	obj,
	oneOf,
	opt,
	ordered,
	Server,
	type Static,
	str,
	type TableItem,
	TypedPath,
	union,
	WorkspaceId,
	whileFollowed,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { PlacedFilePath } from "./file-mention.ts";
import { filesPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";

/** A full path on a machine as typed (`TypedPath`: either system's spelling), a file's or a folder's. */
export const FilePath = TypedPath;

/**
 * A name of an entry in a folder: no `/`, `\\` or NUL, never `.` or `..` (what the routes' addresses take as a name),
 * checked at the wire.
 */
export const FileName = str({ min: 1, max: 255, pattern: "^(?!\\.\\.?$)[^/\\\\\\x00]+$" });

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

/**
 * A folder's entry as its listing holds it: the entry, and its place's group (`bucket`: 0 a folder, 1 anything else),
 * so the listing's order is folders first, then by name (UTF-16 code unit order, as Chord compares).
 */
export const FolderEntry = obj({
	name: str(),
	path: str(),
	kind: FileEntryKind,
	size: int({ min: 0 }),
	modified: int<EpochMs>({ min: 0 }),
	bucket: int({ min: 0, max: 1 }),
});

/** A folder's entry as its listing holds it (see `FolderEntry`). */
export type FolderEntry = Static<typeof FolderEntry>;

/** A folder listing's order: folders first, then by name; each entry by its path. */
export const FolderEntryOrder = ordered(FolderEntry, { key: ["path"], order: ["bucket", "name"] });

/**
 * Why a followed read failed (a machine out of reach, a path not there, a folder that can't be read): the reason in
 * Files' words where it has them (`message`), and the server's or the machine's own (`details`). A followed read answers
 * its failure as a value, so a holder shows it (and its Retry), never a load that doesn't end.
 */
export const ReadFailure = obj({ kind: lit("failed"), message: opt(MessageSchema), details: str() });

/** Why a followed read failed (see `ReadFailure`). */
export type ReadFailure = Static<typeof ReadFailure>;

/**
 * The machine's home folder as `Files` follows it: found (resolved), with the folder its scratch folders go in
 * (`scratch`, resolved once one was made: a location picker tells a scratch folder by it), or why not.
 */
export const HomeRead = union([obj({ kind: lit("found"), home: FolderPath, scratch: TypedPath }), ReadFailure]);

/** The machine's home folder as `Files` follows it (see `HomeRead`). */
export type HomeRead = Static<typeof HomeRead>;

/** What a shown path names, as `FileShown` follows it: found (links resolved), or why not. */
export const ShownEntry = union([obj({ kind: lit("found"), entry: FileEntry }), ReadFailure]);

/** What a shown path names (see `ShownEntry`). */
export type ShownEntry = Static<typeof ShownEntry>;

/**
 * How the read of a folder listing's `entries` stands, while they are followed (a holder reads both): its first read
 * under way, read (`count` entries listed), or failed (its rows then are what the last read before it listed, none
 * after a first read that failed).
 */
export const FolderRead = union([
	obj({ kind: lit("reading") }),
	obj({ kind: lit("read"), count: int({ min: 0 }) }),
	ReadFailure,
]);

/** How a folder listing's read stands (see `FolderRead`). */
export type FolderRead = Static<typeof FolderRead>;

/**
 * What a person reaches on the machine as `Files.access` shows it: all of it (`use`), or only `folders` (`read`: full
 * paths as the machine spells them, the place's folders, sorted, then the place's uploads folder).
 */
export const FilesReach = union([obj({ kind: lit("use") }), obj({ kind: lit("read"), folders: arr(str()) })]);

/** What a person reaches on the machine (see `FilesReach`). */
export type FilesReach = Static<typeof FilesReach>;

/**
 * What `Files`, `FolderListing` and `FileShown` admit a person with: their access, from the machine's ticks at the
 * place alone (`placeAccess`); for Read the objects read the place's folders themselves, at each use.
 */
export const FilesAdmitted = obj({ access: oneOf("use", "read") });

/** What a person is admitted with (see `FilesAdmitted`). */
export type FilesAdmitted = Static<typeof FilesAdmitted>;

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
 * What a completion found in a folder: the folder as the machine spells it (placed: what the entries' paths start
 * with), its best entries by name (dotted ones last unless the start typed is dotted, then folders first, then by rank;
 * a link as what it leads to, with `placed`: that file or folder as the machine spells it, so a link and its target
 * are one file), and whether a bound cut the folder's read (`partial`).
 */
export const FilesCompleted = obj({
	folder: FolderPath,
	entries: arr(
		obj({
			name: str(),
			kind: oneOf("file", "directory"),
			placed: opt(PlacedFilePath),
		}),
	),
	partial: bool(),
});

/**
 * What of a folder's path isn't there (`Files.nearestFolder`): the names below the nearest folder that is, on the way
 * to it, in order (none: the folder is there).
 */
export const NearestFolder = obj({ missing: arr(str()) });

/** What of a folder's path isn't there (see `NearestFolder`). */
export type NearestFolder = Static<typeof NearestFolder>;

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

/** How many entries a folder listing shows first, and how many more each `more` adds. */
export const FILES_PAGE = 200;

/**
 * One machine's files as a person reaches them from `workspace`: for a person with Use or Read on `machine` there,
 * live (both withdrawn end the hold), else denied with the machine rule's message. Every path is placed first: full,
 * resolved through links; for Read it must then be in the place's folders or its uploads folder, else it is refused
 * (`outsideFolders`), and `upload`, `makeFolder` and `nearestFolder` are refused (`viewOnly`, `makeNeedsUse`;
 * `attach` lands a message's file all the same). A change of what the person reaches (a role, the place's folders)
 * admits them afresh.
 */
export const Files = filesPlugin.remote("files", {
	// 2: `search`; 3: `complete`; 4: `page`; 5: `attach`; 6: `home` followed state (no method), a folder's entries a
	// `FolderListing` of its own; 7: paths in either system's spelling (`FilePath`: a Windows one too), `folder`,
	// `complete`'s placed folder; 8: `search`'s `only` (folders alone, a location picker's search); 9: `home`'s
	// `scratch`; 10: `access`, the admission's reach; 11: `makeFolder`, `nearestFolder`. An older holder gets
	// `contract_mismatch` (a page from before reloads).
	version: 11,
	params: { workspace: WorkspaceId, machine: MachineId },
	hostAddress: () => Server(),
	admission: FilesAdmitted,
	state: {
		/** The machine's home folder, resolved: read once while followed, again at `refresh` (a failure is its value). */
		home: whileFollowed(HomeRead),
		/**
		 * What the person reaches on the machine (`FilesReach`): Read's folders then the place's uploads folder, read
		 * from the machine once while followed (its first read failing: the folders alone).
		 */
		access: whileFollowed(FilesReach),
	},
	methods: {
		/** Reads the machine's home folder again (a Retry after a failure). */
		refresh: method(obj({})),
		/**
		 * Folder `path` placed: as the machine spells it, links resolved (`placedFolder`), what a page stores as a
		 * location's folder (a picked one); refused when it is missing or no folder.
		 */
		folder: method(obj({ path: FilePath }), FolderPath),
		/**
		 * Folder `path` made, with every missing folder on its way (one there already kept as it is), then placed as
		 * `folder` places it: a location picker's Create. Refused for Read (`makeNeedsUse`), for a path full by another
		 * system than the machine's (`notFullPath`), and where the machine can't make it (a file on its way, no
		 * permission).
		 */
		makeFolder: method(obj({ path: FilePath }), FolderPath),
		/**
		 * What of folder `path` isn't there (`NearestFolder`): what a `makeFolder` of it would make. Refused as
		 * `makeFolder` is for Read, and where the nearest entry there is no folder (a file, a link leading nowhere).
		 */
		nearestFolder: method(obj({ path: FilePath }), NearestFolder),
		/** What `path` names, resolved through links (never `symlink`): a one-off probe (a link's target, a place). */
		info: method(obj({ path: FilePath }), FileEntry),
		/**
		 * The files and folders below folder `folder` best matching `query` on their paths relative to it (the
		 * machine's daemon search where it has one, else the composer's ranking within the search's bounds): the
		 * `file` mention type's source. With `only: "folders"`, the folders alone, ranked on their own paths (a
		 * location's search).
		 */
		search: method(obj({ folder: FilePath, query: str({ max: 200 }), only: opt(lit("folders")) }), FilesFound),
		/**
		 * Folder `folder`'s entries whose names best match `prefix` (all for an empty one), read once within a bound,
		 * folders first: the `@` path completion's one step.
		 */
		complete: method(obj({ folder: FilePath, prefix: str({ max: 255, pattern: "^[^/\\\\]*$" }) }), FilesCompleted),
		/** File `path`'s content: its text when it is UTF-8 of at most `FILES_TEXT_MAX` bytes, else only its size. */
		read: method(obj({ path: FilePath }), FileContent),
		/**
		 * Where a browser downloads file `path` from: its download address, signed in as the calling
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
		 * folder in the machine's uploads folder (`MachineHost.uploads`), made when missing; the file's full
		 * path there, under a name no other upload takes (a random prefix before `name`, `<8 hex>-<name>`, `name` cut
		 * to fit the machine's longest), and its upload address as `upload` answers it.
		 */
		attach: method(obj({ name: FileName }), obj({ url: str(), path: FilePath })),
		/** What `name` in folder `folder` is, its last component not followed: absent only when the machine says so. */
		entry: method(obj({ folder: FilePath, name: FileName }), FoundEntry),
	},
});

/** The most bytes one upload carries: 2 GiB. */
export const FILES_UPLOAD_MAX = 2 * 1024 * 1024 * 1024;

/**
 * Folder `path`'s entries of one machine as a person reaches it from `workspace` (one object per screen: `screen`),
 * folders first, then by name (`FolderEntryOrder`); with `folders`, only its folders (a folder picker's); without
 * `hidden`, none whose name a listing hides (`hiddenName`: dotfiles but a project's own, a desktop's junk). Admitted as
 * `Files` is. The folder is read whole once while the list is followed and kept for every screen of it, read again
 * after an upload landed in it or at `refresh` (a Retry, a refresh asked): a change made otherwise shows at the next
 * read. `entries` shows `FILES_PAGE` at first, `more` adds as many (no read); `status` says how the read stands, a
 * failure with its words (so a holder never takes a failed read for an empty folder), and `refresh` reads again. For
 * Read, a folder outside the place's folders and its uploads folder, or one whose path is no placed one (a link), fails
 * its read with `outsideFolders` and lists nothing; the place's folders changing reads it again.
 */
export const FolderListing = filesPlugin.remote("folder", {
	// 2: a path in either system's spelling (`FilePath`: a Windows one too); 3: `hidden`.
	version: 3,
	params: {
		workspace: WorkspaceId,
		machine: MachineId,
		path: FilePath,
		folders: bool(),
		hidden: bool(),
		screen: str({ max: 200 }),
	},
	hostAddress: () => Server(),
	admission: FilesAdmitted,
	state: { entries: listOf(FolderEntry), status: whileFollowed(FolderRead) },
	methods: {
		/** Adds the next `FILES_PAGE` entries to the list. */
		more: method(obj({})),
		/** Reads the folder again (a failed read too). */
		refresh: method(obj({})),
	},
});

/**
 * What path `path` of one machine names, as a person reaches it from `workspace`, resolved through links: `entry`,
 * read while followed, again when an upload landed on it or at `refresh`; a path that names nothing, or a machine out
 * of reach, is its failure with its words. Admitted as `Files` is; for Read, a path outside the place's folders and its
 * uploads folder (its links followed) fails with `outsideFolders`, read again when the place's folders change.
 */
export const FileShown = filesPlugin.remote("file", {
	// 2: a path in either system's spelling (`FilePath`: a Windows one too).
	version: 2,
	params: { workspace: WorkspaceId, machine: MachineId, path: FilePath },
	hostAddress: () => Server(),
	admission: FilesAdmitted,
	state: { entry: whileFollowed(ShownEntry) },
	methods: {
		/** Reads what the path names again. */
		refresh: method(obj({})),
	},
});

/**
 * A file type a name says: an extension (lower case, no dot) and the MIME type of files named so (`text/x-rust` for
 * `rs`): what the File pane's foot says, and what the download route types the file by (on the server: a plugin adds
 * there from its server facet). A download is an attachment, never shown on Pi's origin, so no type makes it run
 * there; how a file shows is its viewers' (`FileViewers`).
 */
export type FileType = { readonly extension: string; readonly type: string };

/**
 * Every file type, by extension in plugin order (the first by plugin name wins an extension; a second is reported), on
 * each host its facets' (the server's and the page's); the files plugin's own are the extensions it knows
 * (`file-type.ts`), on both.
 */
export const FileTypes = filesPlugin.registry<readonly FileType[], ReadonlyMap<string, TableItem<FileType>>>("types", {
	version: 1,
});

/** Adds `types` to the MIME types file names say. */
export function fileTypes(self: FacetSelf, types: readonly FileType[]): void {
	collect(self, FileTypes, types);
}
