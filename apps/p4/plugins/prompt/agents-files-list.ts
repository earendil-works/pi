// `AgentsFilesList` (`pi.prompt.agents-files-list`): the AGENTS.md files an agent working at one location gets, as the
// server finds them on the location's machine, for the AGENTS.md files' Settings part. Served on the server
// (`agents-files-object.ts`), admitted by the machine rule (a person with Use on the machine at `workspace`), live: a
// file created, emptied or removed changes the list. Every file each switch could give is listed with its switch; the
// holder keeps those its switches turn on. Plugin-internal, data only: the server and the page import it.

import {
	int,
	KindName,
	listOf,
	obj,
	oneOf,
	ordered,
	Server,
	type Static,
	str,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { ListedFolder, ListedMachine } from "./listed-location.ts";
import { LookStatus } from "./look-status.ts";
import { promptPlugin } from "./plugin.ts";

/** The switch a file comes by (`AgentsFilesSwitches`' names). */
export const AgentsFileSource = oneOf("serverGlobal", "machineGlobal", "workingFolder");

/** The switch a file comes by. */
export type AgentsFileSource = Static<typeof AgentsFileSource>;

/** A candidate file found at a location: its full path, its switch, and which candidates are one file (`FileRow`). */
export type FoundFile = { readonly path: string; readonly source: AgentsFileSource; readonly same: number };

/** The candidate files found at a location, in prompt order. */
export type FoundFiles = { readonly kind: "found"; readonly files: readonly FoundFile[] };

/**
 * A file as the list holds it: its place in prompt order, its full path, its switch, and `same`, which candidates are
 * one file (the same folder on the same machine, through links: one id per file in a look), so the holder keeps only the
 * first whose switch is on.
 */
export const FileRow = obj({ position: int(), path: str(), source: AgentsFileSource, same: int() });

/** A file as the list holds it (see `FileRow`). */
export type FileRow = Static<typeof FileRow>;

/** The order a list's files are found in. */
export const FileOrder = ordered(FileRow, { key: ["source", "path"], order: ["position"] });

/**
 * The AGENTS.md files at `machine`'s `folder` (`HOME_FOLDER`: the machine's home), for a person with Use on the machine
 * at `workspace`, else denied with the machine rule's message.
 */
export const AgentsFilesList = promptPlugin.remote("agents-files-list", {
	// 2: `files` is a list of every candidate, how the look stands `status` (version 1's holders are refused).
	// 3: a folder or path in either system's spelling (`FolderPath`: a Windows one too).
	version: 3,
	params: { workspace: WorkspaceId, machine: ListedMachine, folder: ListedFolder },
	hostAddress: () => Server(),
	// The machine's kind, from the server's answer: which connector reaches it, and whether it is the server's own.
	admission: obj({ kind: KindName }),
	state: { status: LookStatus, files: listOf(FileRow) },
});

/**
 * The paths of `files` the agent reads: those `switches` turn on, then the first of each file (one reached twice, as the
 * global folder again by the walk, is read once), as the prompt reads them.
 */
export function applied(
	files: readonly Pick<FileRow, "path" | "source" | "same">[],
	switches: Readonly<Record<AgentsFileSource, boolean>>,
): readonly string[] {
	const seen = new Set<number>();
	const paths: string[] = [];
	for (const file of files) {
		if (!switches[file.source] || seen.has(file.same)) continue;
		seen.add(file.same);
		paths.push(file.path);
	}
	return paths;
}
