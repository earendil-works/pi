// `AgentsFilesList` (`pi.prompt.agents-files-list`): the AGENTS.md files an agent working at one location gets.
// Live, admitted by the machine rule (a person with Use on the machine at `workspace`). Every file each switch could
// give is listed with its switch; the holder keeps those its switches turn on.

import { arr, int, KindName, lit, obj, oneOf, Server, type Static, str, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ListedFolder, ListedMachine, LookWithin } from "./listed-location.ts";
import { lookedOf } from "./looked.ts";
import { promptPlugin } from "./plugin.ts";

/** The switch a file comes by (`AgentsFilesSwitches`' names). */
export const AgentsFileSource = oneOf("serverGlobal", "machineGlobal", "workingFolder");

/** The switch a file comes by. */
export type AgentsFileSource = Static<typeof AgentsFileSource>;

/**
 * A candidate file found at a location: its full path, its switch, and `same`, which candidates are one file (the same
 * folder on the same machine, through links: one id per file in a look), so the holder keeps only the first whose
 * switch is on.
 */
export const FoundFile = obj({ path: str(), source: AgentsFileSource, same: int() });

/** A candidate file found at a location (see `FoundFile`). */
export type FoundFile = Static<typeof FoundFile>;

/** The candidate files found at a location, in prompt order. */
export const FoundFiles = obj({ kind: lit("found"), files: arr(FoundFile) });

/** The candidate files found at a location (see `FoundFiles`). */
export type FoundFiles = Static<typeof FoundFiles>;

/**
 * The AGENTS.md files at `machine`'s `folder` (`HOME_FOLDER`: the machine's home), for a person with Use on the machine
 * at `workspace` (or Read, with `folder` in the place's folders), else denied with the words of the rule that refused.
 */
export const AgentsFilesList = promptPlugin.remote("agents-files-list", {
	// 2: how the look stands and what it found are one value, `looked` (version 1's holders are refused).
	version: 2,
	params: { workspace: WorkspaceId, machine: ListedMachine, folder: ListedFolder },
	hostAddress: () => Server(),
	// The machine's kind, from the server's answer: which connector reaches it, and whether it is the server's own.
	admission: obj({ kind: KindName, within: LookWithin }),
	state: { looked: lookedOf(FoundFiles) },
});

/**
 * The paths of `files` the agent reads: those `switches` turn on, then the first of each file (one reached twice, as the
 * global folder again by the walk, is read once), as the prompt reads them.
 */
export function applied(
	files: readonly FoundFile[],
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
