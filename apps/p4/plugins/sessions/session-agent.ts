// A session's agent thing on the page (target §9): its kind's last row living right here (rows come nearest last),
// held once per page reading the members a session's views read (its conversations, their choices, the main one, the
// session's model and location: all plain state, anyone let in on it reads them), so the composer, the location line,
// the subagents' bar and the main conversation share one reference and one snapshot. The main conversation
// (`useMainConversation`) is A's `main`: `undefined` until A answers it.

import { idOf, type SessionId } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { type Held, type Hold, useThing, useThings } from "@earendil-works/p4/v1/web";
import { AgentKind } from "./contract.ts";

/** What a session's views read of its agent thing: its first answer carries them all. */
const SESSION_READ = ["settings", "conversations", "main", "model", "location"] as const;

/** A session's agent thing as its views read it (`useSessionAgent`). */
export type SessionAgent = Held<typeof AgentKind.contract, typeof SESSION_READ>;

/** Session `session`'s agent thing, held (loading while its row or its object loads). */
export function useSessionAgent(session: SessionId): Hold<typeof AgentKind.contract, typeof SESSION_READ> {
	const listed = useThings(session, { kind: AgentKind });
	const nearest = listed.kind === "ready" ? listed.rows.at(-1) : undefined;
	// Only the session's own: a row from above is no session's agent thing.
	const own = nearest?.from === null ? idOf(AgentKind, nearest) : undefined;
	return useThing(AgentKind, session, own, SESSION_READ);
}

/** Session `session`'s main conversation: A's `main`, `undefined` until A answers it. */
export function useMainConversation(session: SessionId): ConversationKey | undefined {
	const agent = useSessionAgent(session);
	return agent.kind === "ready" ? (agent.held.data.main ?? undefined) : undefined;
}
