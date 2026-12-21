// A session's agent thing on the page (target §9), held once per page whatever each caller reads.
// Each caller reads only the members it uses, so a change of one it doesn't read (a subagent's activity in
// `conversations`) renders it not. A failed or refused list, and a session without an agent thing of its own, answer
// failed and unavailable, never loading for good.

import { idOf, type SessionId, type Workspace } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { type Held, type Hold, type Read, useThing, useThings, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useLayoutEffect, useMemo } from "react";
import { AgentKind, ROOT_MAIN, type SessionSummary } from "./contract.ts";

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
	switch (listed.kind) {
		case "loading":
			return hold;
		case "unavailable":
			return NO_AGENT;
		case "failed":
			return listed;
		case "ready":
			return own === undefined ? NO_AGENT : hold;
	}
}

/**
 * Session `session`'s main conversation: its workspace hold's states, ready with its summary's `main` (see
 * `useMainConversation`).
 */
export type MainConversation =
	| Exclude<Hold<typeof Workspace>, { readonly kind: "ready" }>
	| { readonly kind: "ready"; readonly main: ConversationKey };

/** What `useMainConversation` reads: the session's row facts, its summary among them. */
const ACTIVITY = ["activity"] as const;

/**
 * Session `session`'s main conversation, from its row's summary (`SessionSummary`'s `main`), so a screen holds its
 * conversation with the session's own hold, never through its agent thing (a list, then the thing: two round trips);
 * else the session's hold's state.
 */
export function useMainConversation(session: SessionId): MainConversation {
	const hold = useWorkspace(session, ACTIVITY);
	// Cast: the things layer checks a session's summary against its kind's in use, `SessionSummary`. None yet: a
	// session no report has summarized, whose main is the root (`setMain` publishes the summary).
	const summary = hold.kind === "ready" ? (hold.held.data.activity.summary as SessionSummary | null) : null;
	const main = summary?.main ?? ROOT_MAIN;
	const notReady = hold.kind === "ready" ? undefined : hold;
	// The same answer while the main conversation stays: the row's other facts change with every report.
	return useMemo(() => notReady ?? { kind: "ready", main }, [notReady, main]);
}

/**
 * What `MainConversationOf` tells its screen: the main conversation (`undefined` until the session's hold answers) and
 * the agent thing's refusal, if any (a reader refused it, or its list, sees no conversation: never loading for good).
 */
export type MainConversationTold = {
	readonly main: ConversationKey | undefined;
	readonly agent: Exclude<NotReady, { readonly kind: "loading" }> | undefined;
};

/** What `MainConversationOf` tells before its first answer. */
export const NOT_TOLD: MainConversationTold = { main: undefined, agent: undefined };

/** The agent thing held reading nothing: only its states. */
const NO_READ = [] as const;

/**
 * Tells `onTold` session `session`'s main conversation (`useMainConversation`) and its agent thing's refusal, each time
 * either changes. The main conversation is read from the session's row facts, which change with every report: this,
 * drawing nothing, renders for them, so a screen holding the told value in its state renders only when it changes.
 */
export function MainConversationOf({
	session,
	onTold,
}: {
	readonly session: SessionId;
	readonly onTold: (told: MainConversationTold) => void;
}): null {
	const hold = useMainConversation(session);
	const main = hold.kind === "ready" ? hold.main : undefined;
	const held = useSessionAgent(session, NO_READ);
	const agent = held.kind === "unavailable" || held.kind === "failed" ? held : undefined;
	// Before the paint: the screen's first drawn frame with the key already has it.
	useLayoutEffect(() => onTold({ main, agent }), [main, agent, onTold]);
	return null;
}
