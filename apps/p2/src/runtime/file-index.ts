// The file index contract (plugins/file-index serves it) lives here, not in the plugin: the chat UIs use it when the
// plugin is installed and must not make chat depend on it (chat works without the plugin loaded).

import { local, method, remote } from "@earendil-works/chord";
import { arr, bool, int, num, obj, opt, type Static, str } from "@earendil-works/pi-schema";
import { param, sessionHost } from "./chord.ts";

export const FileItemSchema = obj({
	path: str(),
	dir: bool(),
	/** UTF-16 offsets into `path` of the characters the query matched, ascending (the popover highlights them). */
	marks: opt(arr(int({ minimum: 0 }))),
});
export type FileItem = Static<typeof FileItemSchema>;
export const CompleteSchema = obj({
	/**
	 * What the user typed after `@`, relative to the session directory: fuzzy words (fzf's syntax), and before a last
	 * `/` a directory to search below (`src/ma`); an empty rest lists that directory.
	 */
	query: str({ maxLength: 200 }),
	limit: opt(int({ minimum: 1, maximum: 100 })),
});
export const CompleteResultSchema = obj({
	items: arr(FileItemSchema),
	/** The search hit its bound on entries: deep or hidden parts of a large tree are left out. */
	truncated: bool(),
	/** The search's walk is over; until then a query later finds more (clients ask again while the popover is open). */
	complete: bool(),
});
export const ListSchema = obj({
	/** A relative directory below the session directory; "" is its root. */
	path: str({ maxLength: 4096 }),
});
export const ListResultSchema = obj({
	entries: arr(obj({ name: str(), dir: bool() })),
	truncated: bool(),
});

/** One conversation's file search (worker-internal, shared by its viewers): opened lazily, reopened after changes. */
export const FileIndexCache = local("p2.file-index-cache", {
	version: 1,
	params: { conversation: param.int({ min: 1 }) },
	members: {
		changes: num(),
		complete: method(CompleteSchema, CompleteResultSchema),
		list: method(ListSchema, ListResultSchema),
	},
});

/**
 * `@` and Tab file completion (p2-tui-port.md section 8.3): the session directory's files and directories, searched
 * by the environment's pi-env daemon (`openFileSearch`). Cwd-relative only, the workspace's confinement; participants
 * only (holding it leases the workspace watch). `changes` advances when files change: clients query again.
 */
export const FileIndex = remote("p2.file-index", {
	version: 3,
	params: { session: param.str(), conversation: param.int({ min: 1 }) },
	hostAddress: sessionHost,
	state: { changes: num() },
	methods: {
		complete: method(CompleteSchema, CompleteResultSchema),
		list: method(ListSchema, ListResultSchema),
	},
});
