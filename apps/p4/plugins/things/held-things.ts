// What a session's agent holds, as the holding publishes it to the harness (target §19: base-internal): the workspace
// the agent holds its things in and every held thing by kind. The sessions plugin's holding (ERNDL-1250) contributes
// it; the harness (ERNDL-1265) serves the registry and reads it.

import { defineRegistry } from "@earendil-works/p4/v1";
import type { HeldThing } from "./contract.worker.ts";

/** One value of the holding: the workspace its things are held in, and the held things by kind name. */
export type Holding = {
	readonly workspace: string;
	/** By kind name, each kind's things nearest last (by depth, then id); a kind whose list didn't change keeps its array. */
	readonly things: ReadonlyMap<string, readonly HeldThing[]>;
};

/**
 * The holding's value: `undefined` while it is not ready yet; `null` when no plugin contributes one (no holding on
 * this worker: the agent holds nothing and the parts are not called).
 */
export const HeldThings = defineRegistry<Holding | undefined, Holding | undefined | null>("things.held", {
	version: 1,
});
