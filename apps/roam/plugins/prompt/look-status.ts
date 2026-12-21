// How a location's look stands, as the prompt plugin's location lists say it.

import { oneOf, type Static } from "@earendil-works/pi-roam/v1";

/**
 * How a location's look stands: `reading` until the first look, `failed` while the machine can't be reached (its rows
 * none), `found` (its rows what was found).
 */
export const LookStatus = oneOf("reading", "failed", "found");

/** How a location's look stands (see `LookStatus`). */
export type LookStatus = Static<typeof LookStatus>;
