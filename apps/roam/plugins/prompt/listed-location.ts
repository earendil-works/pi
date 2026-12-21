// A location as the prompt plugin's server lists take it in params, and its key for the worker's per-location maps.

import { oneOf, PLACED_PATH_PATTERN, type Static, str } from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import type { Location } from "@earendil-works/pi-roam/v1/harness";

/** A location's machine in params: its thing's id (the machine's own id schema). */
export const ListedMachine = MachineId;

/**
 * A location's folder in params: a stored location's, so placed (`PLACED_PATH_PATTERN`, `FolderPath`'s: one folder,
 * one list; params take no union of schemas, so the brand is not this schema's), or `""` for the machine's home (where
 * a new session starts there).
 */
export const ListedFolder = str({ max: 4096, pattern: `^$|${PLACED_PATH_PATTERN}` });

/**
 * Where a location's list may look, by who holds it: anywhere its folder leads (Use, Work), or only at a placed folder
 * (`place`: a person with Read alone, its path its own, no link on the way).
 */
export const LookWithin = oneOf("machine", "place");

/** Where a location's list may look (see `LookWithin`). */
export type LookWithin = Static<typeof LookWithin>;

/**
 * The place a location's object is bound to, in params: `NO_PLACE` for one that looks anywhere (Use, Work), else the
 * workspace a person with Read holds the list at (see `LookBound`). Params take no union of schemas: one text.
 */
export const ListedPlace = str({ max: 200 });

/** No place: a location's object that looks anywhere its folder leads. */
export const NO_PLACE = "";

/** The machine's home as a `ListedFolder`. */
export const HOME_FOLDER = "";

/** A location's key in a map of what is kept per location: its machine and folder. */
export function locationKey({ machine, folder }: Location): string {
	return `${machine}\n${folder}`;
}
