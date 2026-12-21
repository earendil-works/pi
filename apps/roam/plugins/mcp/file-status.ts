// The file servers' status contracts on the server: the worker's `McpFileReport` and the pages' `McpFileStatus`.
// Pages never hold a worker's object for it, so showing the status never starts a worker nor keeps one up.
// `McpFileStatus` is admitted from the caller's answer on the session's agent thing, so everyone who may read the
// session reads it. Nothing is stored. Plugin-internal.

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
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { McpServerKey, McpStatus, McpTool } from "./contract.ts";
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

/** A server by URL a Settings server replaces at a location: its name and address. */
const Replaced = obj({ name: str(), url: str() });

/**
 * What a location shows: reading, off (no MCP files thing held), no machine, or the files read with the servers by URL
 * the Settings servers replace.
 */
const PlaceState = union([
	obj({ kind: lit("reading") }),
	obj({ kind: lit("off") }),
	obj({ kind: lit("noMachine") }),
	obj({ kind: lit("read"), files: arr(FileRead), replaced: arr(Replaced) }),
]);

/**
 * A file server at a location: its name, its status, the tools it lists last, and for a server by URL its address and
 * key (`serverKey`: what its sign-in is kept under; `null`: a program).
 */
const ServerStatus = obj({
	name: str(),
	status: McpStatus,
	tools: arr(McpTool),
	http: union([nul(), obj({ url: str(), key: McpServerKey })]),
});

/** One location's servers: its machine (the thing's id) and folder, its state and its servers. */
export const PlaceStatus = obj({
	machine: MachineId,
	folder: FolderPath,
	state: PlaceState,
	servers: arr(ServerStatus),
});

/** One location's servers (see `PlaceStatus`). */
export type PlaceStatus = Static<typeof PlaceStatus>;

/**
 * The file servers' status: `reading` until the worker knows its locations, then the places and the thing in effect.
 */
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
	// Served on the server, `null` while no worker reports; a folder or path in either system's spelling (`FolderPath`:
	// a Windows one too); servers by URL, and those Settings servers replace.
	version: 4,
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
	// A folder or path in either system's spelling (`FolderPath`: a Windows one too); servers by URL.
	version: 3,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { missing: bool() },
	methods: { report: method(obj({ status: FileStatus })) },
});
