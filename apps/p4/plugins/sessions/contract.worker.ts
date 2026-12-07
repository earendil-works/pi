// The sessions plugin's contract for worker facets: `Subagents`, the subagents a session's reporter reports beside
// its main conversation, which the subagents plugin contributes from its roster (an optional dependency is a registry its
// dependent owns, Chord §25). Base-internal: plugins other than the subagents plugin contribute nothing to it.

import type { ConversationKey } from "@earendil-works/p4/v1";
import { sessionsPlugin } from "./plugin.ts";

/** The session's subagents by conversation, each with its name: a key that leaves the map ended. */
export type SubagentsMap = ReadonlyMap<ConversationKey, { readonly name: string }>;

/** No subagents (nothing contributes). */
export const NO_SUBAGENTS: SubagentsMap = new Map();

/**
 * The session's subagents (see `SubagentsMap`), served by the sessions plugin's worker facet: the first contribution
 * by plugin name; none without one.
 */
export const Subagents = sessionsPlugin.registry<SubagentsMap, SubagentsMap>("subagents", {
	version: 1,
});
