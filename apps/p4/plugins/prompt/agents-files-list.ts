// `AgentsFilesList` (`pi.prompt.agents-files-list`): the AGENTS.md files an agent working at one location gets, as the
// server finds them on the location's machine, for the AGENTS.md files' Settings part. Served on the server
// (`agents-files-object.ts`), admitted by the machine rule (a person with Use on the machine at `workspace`), live: a
// file created, emptied or removed changes the list. Every file each switch could give is listed with its switch; the
// holder keeps those its switches turn on. Plugin-internal, data only: the server and the page import it.

import {
	arr,
	type FolderPath,
	KindName,
	lit,
	obj,
	oneOf,
	Server,
	type Static,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { promptPlugin } from "./plugin.ts";

/** The switch a file comes by (`AgentsFilesSwitches`' names). */
export const AgentsFileSource = oneOf("serverGlobal", "machineGlobal", "workingFolder");

/** The switch a file comes by. */
export type AgentsFileSource = Static<typeof AgentsFileSource>;

/**
 * The files found at a location: `reading` until the first look; `failed` when the machine can't be reached now;
 * `found` with each file's full path and its switch, in prompt order.
 */
export const AgentsFilesFound = union([
	obj({ kind: lit("reading") }),
	obj({ kind: lit("failed") }),
	obj({ kind: lit("found"), files: arr(obj({ path: str(), source: AgentsFileSource })) }),
]);

/** The files found at a location (see `AgentsFilesFound`). */
export type AgentsFilesFound = Static<typeof AgentsFilesFound>;

/** A location's folder in params: a full path, or `""` for the machine's home (where a new session starts there). */
export const ListedFolder = str<FolderPath | "">({ max: 4096, pattern: "^(/|$)" });

/** The machine's home as a `ListedFolder`. */
export const HOME_FOLDER = "";

/**
 * The AGENTS.md files at `machine`'s `folder` (`HOME_FOLDER`: the machine's home), for a person with Use on the machine
 * at `workspace`, else denied with the machine rule's message.
 */
export const AgentsFilesList = promptPlugin.remote("agents-files-list", {
	version: 1,
	params: { workspace: WorkspaceId, machine: str<MachineId>({ min: 1, max: 200 }), folder: ListedFolder },
	hostAddress: () => Server(),
	// The machine's kind, from the server's answer: which connector reaches it, and whether it is the server's own.
	admission: obj({ kind: KindName }),
	state: { files: AgentsFilesFound },
});
