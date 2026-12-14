// A session's agent thing on the page (target §9): its kind's last row living right here (rows come nearest last),
// held once per page (one reference, whatever each caller reads), each caller reading only the members it uses, so a
// change of one it doesn't read (a subagent's activity in `conversations`) renders it not. A list that failed or was
// refused, and a session without an agent thing of its own, answer failed and unavailable, never loading for good. The
// main conversation (`useMainConversation`) is A's `main`, answered with the hold's states.

import { idOf, type SessionId } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { type Held, type Hold, type Read, useErrorText, useThing, useThings } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { AgentKind } from "./contract.ts";

/** The agent thing's contract. */
type AgentContract = (typeof AgentKind)["contract"];

/** A session's agent thing as a caller reading `R` has it (`useSessionAgent`). */
export type SessionAgent<R extends Read<AgentContract> = readonly []> = Held<AgentContract, R>;

/** A hold's states but ready (loading, unavailable, failed): what a hook over A answers while it has no value. */
export type NotReady = Exclude<Hold<AgentContract>, { readonly kind: "ready" }>;

/** A session without an agent thing of its own (a row from above is no session's agent thing), or its list refused. */
const NO_AGENT = { kind: "unavailable", why: undefined } as const;

/**
 * Session `session`'s agent thing, held, reading `read`: loading while its row or its object loads; failed or
 * unavailable when its list is (or when the session has no agent thing of its own), as the hold of A itself is.
 */
export function useSessionAgent<const R extends Read<AgentContract>>(
	session: SessionId,
	read: R,
): Hold<AgentContract, R> {
	const listed = useThings(session, { kind: AgentKind });
	const nearest = listed.kind === "ready" ? listed.rows.at(-1) : undefined;
	// Only the session's own: a row from above is no session's agent thing.
	const own = nearest?.from === null ? idOf(AgentKind, nearest) : undefined;
	const hold = useThing(AgentKind, session, own, read);
	const errorText = useErrorText();
	const failed = useMemo(
		() => (listed.kind === "failed" ? ({ kind: "failed", error: errorText(listed.error) } as const) : undefined),
		[listed, errorText],
	);
	switch (listed.kind) {
		case "loading":
			return hold;
		case "denied":
			return NO_AGENT;
		case "failed":
			return failed!;
		case "ready":
			return own === undefined ? NO_AGENT : hold;
	}
}

/** Session `session`'s main conversation: A's hold's states, ready with A's `main` (see `useMainConversation`). */
export type MainConversation = NotReady | { readonly kind: "ready"; readonly main: ConversationKey };

/** What `useMainConversation` reads: `main` alone. */
const MAIN = ["main"] as const;

/** A's `main` before A's row is read. */
const LOADING = { kind: "loading" } as const;

/** Session `session`'s main conversation: A's `main` once A answers it, else A's hold's state. */
export function useMainConversation(session: SessionId): MainConversation {
	const agent = useSessionAgent(session, MAIN);
	const notReady = agent.kind === "ready" ? undefined : agent;
	// `null` while A's row is not read yet.
	const main = agent.kind === "ready" ? (agent.held.data.main ?? undefined) : undefined;
	return useMemo(() => notReady ?? (main === undefined ? LOADING : { kind: "ready", main }), [notReady, main]);
}
