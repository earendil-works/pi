// The conversations a session's side pane can show (Files, Changes: `usePaneConversations`): the main one first, then
// each subagent not archived, newest first, as A's `subagents` lists them. A subagent archived leaves the list; one
// spawned joins it. The rows A reports change with every report (a run, an entry's time): the answer is one object while
// the keys and names stay, so a pane renders for them only when the list itself changes.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { useMemo, useState } from "react";
import type { SubagentRow } from "./contract.ts";
import { type NotReady, useMainConversation, useSessionAgent } from "./session-agent.ts";

/** One conversation a pane can show: the session's main one, or a subagent's by its name. */
export type PaneConversation =
	| { readonly kind: "main"; readonly conversation: ConversationKey }
	| { readonly kind: "subagent"; readonly conversation: ConversationKey; readonly name: string };

/** The conversations a pane can show, main first; else the session's or its agent thing's hold state. */
export type PaneConversations =
	| NotReady
	| { readonly kind: "ready"; readonly conversations: readonly PaneConversation[] };

/** What the list reads of A: its subagents not archived. */
const SUBAGENTS = ["subagents"] as const;

/** Loading: A's subagents or the main conversation not read yet. */
const LOADING = { kind: "loading" } as const;

/**
 * The conversations a side pane of session `session` can show (see the file's head): loading while the session's main
 * conversation or A's subagents load; the session's hold state, else A's, while either is refused or failed.
 */
export function usePaneConversations(session: SessionId): PaneConversations {
	const main = useMainConversation(session);
	const agent = useSessionAgent(session, SUBAGENTS);
	const rows = agent.kind === "ready" ? agent.held.data.subagents.rows : undefined;
	const mainKey = main.kind === "ready" ? main.main : undefined;
	// The keys and names alone: a report changes the rows' other fields, never these, at nearly every step.
	const named = useNamed(rows, mainKey);
	const notReady = main.kind !== "ready" ? main : agent.kind !== "ready" ? agent : undefined;
	return useMemo((): PaneConversations => {
		if (notReady !== undefined) return notReady;
		if (mainKey === undefined || named === undefined) return LOADING;
		return { kind: "ready", conversations: [{ kind: "main", conversation: mainKey }, ...named] };
	}, [notReady, mainKey, named]);
}

/**
 * The subagents of `rows` but the main conversation (a subagent made main moves to the list's head) as pane rows: one
 * array while each key and name stays.
 */
function useNamed(
	rows: readonly SubagentRow[] | undefined,
	main: ConversationKey | undefined,
): readonly PaneConversation[] | undefined {
	const fresh = useMemo(
		() =>
			rows
				?.filter((row) => row.conversation !== main)
				.map((row): PaneConversation => ({ kind: "subagent", conversation: row.conversation, name: row.name })),
		[rows, main],
	);
	// The list last answered, kept while each row says the same (React's state from the previous render).
	const [kept, setKept] = useState(fresh);
	if (fresh === kept || sameRows(fresh, kept)) return kept;
	setKept(fresh);
	return fresh;
}

/** Whether `a` and `b` list the same conversations by the same names, in order. */
function sameRows(a: readonly PaneConversation[] | undefined, b: readonly PaneConversation[] | undefined): boolean {
	if (a === undefined || b === undefined || a.length !== b.length) return false;
	return a.every((row, at) => {
		const other = b[at]!;
		return row.conversation === other.conversation && nameOf(row) === nameOf(other);
	});
}

/** A row's name: a subagent's, none for the main conversation. */
function nameOf(row: PaneConversation): string | undefined {
	return row.kind === "subagent" ? row.name : undefined;
}
