// A location as the prompt plugin's server lists take it in params (`AgentsFilesList`, `SkillsList`): a machine, and a
// folder on it or the machine's home; and a location's key, for the worker's maps of what it keeps per location. Data
// only: the server, the worker and the page import it.

import { FULL_PATH_PATTERN, str } from "@earendil-works/p4/v1";
import { MachineId } from "@earendil-works/p4/v1/environments";
import type { Location } from "@earendil-works/p4/v1/harness";

/** A location's machine in params: its thing's id (the machine's own id schema). */
export const ListedMachine = MachineId;

/**
 * A location's folder in params: a full path (a stored location's, so placed: one folder, one list), or `""` for the
 * machine's home (where a new session starts there).
 */
export const ListedFolder = str({ max: 4096, pattern: `^$|${FULL_PATH_PATTERN}` });

/** The machine's home as a `ListedFolder`. */
export const HOME_FOLDER = "";

/** A location's key in a map of what is kept per location: its machine and folder. */
export function locationKey({ machine, folder }: Location): string {
	return `${machine}\n${folder}`;
}
