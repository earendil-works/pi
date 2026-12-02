// The sessions plugin's contract for worker facets: `SessionAgents`, the subagents a session's reporter reports beside
// its main conversation, which the subagents plugin contributes from its roster (an optional dependency is a registry its
// dependent owns, Chord §25). Base-internal: plugins other than the subagents plugin contribute nothing to it.

import { type ConversationKey, defineRegistry } from "@earendil-works/p4/v1";

/** The session's subagents by conversation, each with its name: a key that leaves the map ended. */
export type SessionAgentsMap = ReadonlyMap<ConversationKey, { readonly name: string }>;

/** No subagents (nothing contributes). */
export const NO_AGENTS: SessionAgentsMap = new Map();

/**
 * The session's subagents (see `SessionAgentsMap`), served by the sessions plugin's worker facet: the first contribution
 * by plugin name; none without one.
 */
export const SessionAgents = defineRegistry<SessionAgentsMap, SessionAgentsMap>("sessions.session-agents", {
	version: 1,
});
