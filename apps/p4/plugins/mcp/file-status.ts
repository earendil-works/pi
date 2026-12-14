// The file servers' status contracts, both on the server: `McpFileReport { session }`, where the session's worker
// reports the servers of its `mcp.json` files (that worker only, held for its whole life), and `McpFileStatus
// { session }`, where pages read the last report of the worker running now (`null`: none runs), admitted from the
// caller's answer on the session's agent thing (`SessionAccess`), so everyone who may read the session reads it. Pages
// never hold a worker's object for it, so showing the status never starts a worker nor keeps one up (`file-board.ts`
// serves both). The status: each location a conversation works at, what was read there (each file read with the
// entries it left out and why, or why nothing runs: no MCP files thing held, no machine) and each server's status with
// its tools; and the MCP files thing in effect (`thing`: the nearest the agents hold, `null`: none), so the page can
// tell whether the list is the one of the thing it shows. Nothing is stored. Plugin-internal: the worker's part
// (`file-report.ts`) and the MCP files' Settings part (`files-settings.tsx`) use them.

import {
	arr,
	bool,
	FolderPath,
	lit,
	method,
	nul,
	obj,
	Server,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/p4/v1";
import { McpStatus, McpTool } from "./contract.ts";
import { McpFilesId } from "./files-kind.ts";
import { mcpPlugin } from "./plugin.ts";

/** An entry a file left out (`server`: its name, `null`: the whole file), and why, in English. */
const FileProblem = obj({ server: union([str(), nul()]), reason: str() });

/**
 * A file at a location: which one, its full path there, whether it was there, whether it was left unread because its
 * switch is off there (`off`), and the entries it left out.
 */
const FileRead = obj({
	source: union([lit("machine"), lit("project")]),
	path: str(),
	found: bool(),
	off: bool(),
	problems: arr(FileProblem),
});

/** What a location shows: reading, off (no MCP files thing held), no machine, or the files read. */
const PlaceState = union([
	obj({ kind: lit("reading") }),
	obj({ kind: lit("off") }),
	obj({ kind: lit("noMachine") }),
	obj({ kind: lit("read"), files: arr(FileRead) }),
]);

/** A file server at a location: its name, its status and the tools it lists last. */
const ServerStatus = obj({ name: str(), status: McpStatus, tools: arr(McpTool) });

/** One location's servers: its machine (the thing's id) and folder, its state and its servers. */
export const PlaceStatus = obj({ machine: str(), folder: FolderPath, state: PlaceState, servers: arr(ServerStatus) });

/** One location's servers (see `PlaceStatus`). */
export type PlaceStatus = Static<typeof PlaceStatus>;

/** The file servers' status: `reading` until the worker knows its locations, then the places and the thing in effect. */
export const FileStatus = union([
	obj({ kind: lit("reading") }),
	obj({ kind: lit("known"), thing: union([McpFilesId, nul()]), places: arr(PlaceStatus) }),
]);

/** The file servers' status (see `FileStatus`). */
export type FileStatus = Static<typeof FileStatus>;

/**
 * The session's file servers as its running worker last reported them (see the file's head); `null` while no worker of
 * the session reports (it isn't running).
 */
export const McpFileStatus = mcpPlugin.remote("file-status", {
	// 2: on the server, `null` while no worker reports (1 was served on the worker). 3: a folder or path in either
	// system's spelling (`FolderPath`: a Windows one too).
	version: 3,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { status: union([FileStatus, nul()]) },
});

/**
 * Where session `session`'s worker reports its file servers (see the file's head); `missing`: the server shows no
 * report (none reported yet, or it was lost: a reload of this plugin on the server), so the worker reports again.
 */
export const McpFileReport = mcpPlugin.remote("file-report", {
	// 2: a folder or path in either system's spelling (`FolderPath`: a Windows one too).
	version: 2,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { missing: bool() },
	methods: { report: method(obj({ status: FileStatus })) },
});
