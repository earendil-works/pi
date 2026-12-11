// `McpFileStatus` (`pi.mcp.file-status`): the servers of `mcp.json` files running for a session, served on its worker
// and admitted from the caller's answer on the session's agent thing (`admitBySessionAccess`), so everyone who may read
// the session reads it. Its one member, `places`: each location a conversation works at, what was read there (each
// file read with the entries it left out and why, or why nothing runs: no MCP files thing held, no machine) and each
// server's status with its tools; and the MCP files thing in effect (`thing`: the nearest the agents hold, `null`:
// none), so the page can tell whether the list is the one of the thing it shows. Nothing is stored: a holder always
// reads the worker's current state, and holding it wakes the session's worker. Plugin-internal: the MCP files'
// Settings part holds it in a session only while the worker runs (`files-settings.tsx`), so it never starts one.

import {
	arr,
	bool,
	FolderPath,
	lit,
	nul,
	obj,
	Session,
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

/** The session's file servers on its worker (see the file's head). */
export const McpFileStatus = mcpPlugin.remote("file-status", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: { status: FileStatus },
	ticks: {
		// Named like the agent thing's Read, which every tick there gives: `admitBySessionAccess` grants it.
		read: { gives: ["status"] },
	},
});
