// A session's agent thing on the page (target §9): its kind's last row living right here (rows come nearest last),
// held once per page (one reference, whatever each caller reads), each caller reading only the members it uses, so a
// change of one it doesn't read (a subagent's activity in `conversations`) renders it not. The main conversation
// (`useMainConversation`) is A's `main`: `undefined` until A answers it.

import { idOf, type SessionId } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { type Held, type Hold, type Read, useThing, useThings } from "@earendil-works/p4/v1/web";
import { AgentKind, type AgentThingId } from "./contract.ts";

/** The agent thing's contract. */
type AgentContract = (typeof AgentKind)["contract"];

/** A session's agent thing as a caller reading `R` has it (`useSessionAgent`). */
export type SessionAgent<R extends Read<AgentContract> = readonly []> = Held<AgentContract, R>;

/** Session `session`'s agent thing, held, reading `read` (loading while its row or its object loads). */
export function useSessionAgent<const R extends Read<AgentContract>>(
	session: SessionId,
	read: R,
): Hold<AgentContract, R> {
	return useThing(AgentKind, session, useAgentThing(session), read);
}

/** Session `session`'s agent thing's id: the last row of its kind living right here; `undefined` while it loads. */
function useAgentThing(session: SessionId): AgentThingId | undefined {
	const listed = useThings(session, { kind: AgentKind });
	const nearest = listed.kind === "ready" ? listed.rows.at(-1) : undefined;
	// Only the session's own: a row from above is no session's agent thing.
	return nearest?.from === null ? idOf(AgentKind, nearest) : undefined;
}

/** What `useMainConversation` reads: `main` alone. */
const MAIN = ["main"] as const;

/** Session `session`'s main conversation: A's `main`, `undefined` until A answers it. */
export function useMainConversation(session: SessionId): ConversationKey | undefined {
	const agent = useSessionAgent(session, MAIN);
	return agent.kind === "ready" ? (agent.held.data.main ?? undefined) : undefined;
}
