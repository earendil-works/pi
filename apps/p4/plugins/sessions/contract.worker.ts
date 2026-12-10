// The sessions plugin's contract for worker facets (`@earendil-works/p4/v1/worker/sessions`): the session's agent thing
// as its agents hold it (`SessionAgent`), a tool's location input resolved as `session__edit` resolves it
// (`PlaceInput`, `placeOf`), and a Stop as p4 makes it (`stopConversation`, counted in `StopsDoc`).

import type { Reference } from "@earendil-works/p4/v1";
import type { AgentKind } from "./contract.ts";
import { sessionsPlugin } from "./plugin.ts";

export { PlaceInput, placeOf } from "./place.ts";
export { StopsDoc, stopConversation } from "./stop.ts";

/** The session's agent thing, held by its worker as the session's agents (Editor of their session). */
export type SessionAgentRef = Reference<typeof AgentKind.contract>;

/**
 * The session's agent thing as its agents hold it on the worker: the sessions plugin's holding contributes what it
 * holds (`HeldThings`' value), and the registry answers its agent thing, the reference the parts are given with;
 * `undefined` until the holding is live and while it hands over. What a plugin acting on the session's own row reads
 * (the subagents' registry, a one-shot's archive, the sessions plugin's own tools).
 */
export const SessionAgent = sessionsPlugin.registry<
	{ readonly agent: SessionAgentRef } | undefined,
	SessionAgentRef | undefined
>("session-agent", { version: 1 });
