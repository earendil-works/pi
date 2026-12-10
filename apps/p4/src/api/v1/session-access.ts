// `SessionAccess`: a caller's answer on a session's agent thing (target-api.md §9), the contract the route to session
// workers holds per caller before it starts or reaches a worker. The base declares it because the base consumes it;
// the sessions plugin serves it on the server, from the session's fixed agent thing and the caller's ticks on it (every
// tick they give included). Until a plugin serves it, no page or person reaches a session's worker.

import { arr, nul, obj, remote, str, union } from "@earendil-works/chord";
import type { AgentThingId } from "../../../plugins/sessions/contract.ts";
import { CallerKey, SessionId } from "./ids.ts";
import { Server } from "./index.ts";

/**
 * Session `session`'s agent thing as `callerKey` (of a principal, filled by trusted admission code, never from
 * input) is let in on it: `null` when not let in (no agent thing, or no tick on it), else the agent thing's id and the
 * ticks the caller holds there.
 */
export const SessionAccess = remote("pi.session-access", {
	version: 1,
	params: { session: SessionId, callerKey: CallerKey },
	hostAddress: () => Server(),
	// `str<AgentThingId>()`, not the sessions contract's schema constant: the base imports that contract for its types
	// only (a value import would load the plugin's contract into the base).
	state: { answer: union([nul(), obj({ agentThing: str<AgentThingId>(), ticks: arr(str()) })]) },
});
