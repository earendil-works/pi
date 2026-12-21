// `SessionAccess` (target §9): a caller's answer on a session's agent thing, which the route to session workers holds
// per caller before it starts or reaches a worker.
// The base declares it because it consumes it; the sessions plugin serves it. Until a plugin serves it, no page or
// person reaches a session's worker.

import { arr, nul, obj, remote, str, union } from "@earendil-works/chord";
import { Server } from "../index.ts";
import { CallerKey, SessionId, ThingId } from "./ids.ts";

/**
 * Session `session`'s agent thing as `callerKey` (of a principal, filled by trusted admission code, never from
 * input) is let in on it: `null` when not let in (no agent thing, or no tick on it), else the agent thing's id and the
 * ticks the caller holds there.
 */
export const SessionAccess = remote("pi.session-access", {
	version: 1,
	params: { session: SessionId, callerKey: CallerKey },
	hostAddress: () => Server(),
	state: { answer: union([nul(), obj({ agentThing: ThingId, ticks: arr(str()) })]) },
});
