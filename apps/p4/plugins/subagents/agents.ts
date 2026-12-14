// A session's subagents on the page (target §9 "Subagents"), from its agent thing A as the page holds it once
// (`useSessionAgent`: its choices and its conversations read): each subagent is a conversation A reports whose
// choices row has a `name` (the session's registry), the running ones first, then by last activity, newest first (every
// view's order: the bar's pills, the list); the archived ones are A's
// `archivedConversations`, followed only while a fold shows them. A refused or failed A answers its state, never a
// list that loads for good. Nothing here wakes the session's worker.

import type { SessionId } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { type NotReady, type SessionAgent, useSessionAgent } from "@earendil-works/p4/v1/web/sessions";
import { useMemo, useState } from "react";

/** What the subagents read of A: its choices, its conversations, its main one. */
const AGENTS_READ = ["settings", "conversations", "main"] as const;

/** A as the subagents read it. */
type AgentsHeld = SessionAgent<typeof AGENTS_READ>;

/** One of A's conversations as its worker reports it (the main one, a subagent's), a row of its `conversations` list. */
export type ConversationRow = AgentsHeld["data"]["conversations"]["rows"][number];

/** One conversation's own choices on A, a row of its `settings` list. */
type SettingRow = AgentsHeld["data"]["settings"]["rows"][number];

/** A subagent: its name and the choices row naming it, and its conversation as A reports it. */
export type Subagent = { readonly name: string; readonly own: SettingRow; readonly row: ConversationRow };

/** What the page knows of a session's agents: the held agent thing, the main conversation's row, the subagents. */
export type Agents = {
	readonly agent: AgentsHeld;
	readonly main: ConversationKey;
	/** The main conversation as A reports it (`undefined` before its worker's first report). */
	readonly mainRow: ConversationRow | undefined;
	/** The subagents not archived, running first, then by last activity (`byWork`). */
	readonly subagents: readonly Subagent[];
	/** The choices rows naming subagents, by conversation (archived ones too): names for any of them. */
	readonly named: ReadonlyMap<ConversationKey, SettingRow>;
};

/** A's states but ready, or ready with what the page knows of the session's agents (`useAgents`). */
export type AgentsHold = NotReady | { readonly kind: "ready"; readonly agents: Agents };

/** A's lists or main conversation before they are read. */
const LOADING = { kind: "loading" } as const;

/**
 * Session `session`'s agents (see the file's head): loading while A, its main conversation or its lists load; A's
 * hold's state when it is refused or failed.
 */
export function useAgents(session: SessionId): AgentsHold {
	const hold = useSessionAgent(session, AGENTS_READ);
	const notReady = hold.kind === "ready" ? undefined : hold;
	const agent = hold.kind === "ready" ? hold.held : undefined;
	const settings = agent?.data.settings;
	const conversations = agent?.data.conversations;
	const main = agent?.data.main ?? undefined;
	const named = useMemo(() => (settings === undefined ? undefined : namedOf(settings.rows)), [settings]);
	// The subagents of the last answer: a subagent whose rows didn't change keeps its object, and the list its array
	// while none changed (the main conversation's activity changes `conversations`, no subagent), so memo rows and the
	// bar's measure skip them. Kept as state set during the render that made a new list (React's "information from
	// previous renders"): the next render keeps that array.
	const [kept, setKept] = useState<readonly Subagent[]>(NO_SUBAGENTS);
	const subagents = useMemo(
		() =>
			conversations === undefined || named === undefined
				? undefined
				: keptSubagents(kept, conversations.rows, named),
		[kept, conversations, named],
	);
	if (subagents !== undefined && subagents !== kept) setKept(subagents);
	const mainRow = useMemo(() => conversations?.rows.find((row) => row.conversation === main), [conversations, main]);
	return useMemo((): AgentsHold => {
		if (notReady !== undefined) return notReady;
		if (agent === undefined || main === undefined || named === undefined || subagents === undefined) return LOADING;
		return { kind: "ready", agents: { agent, main, mainRow, subagents, named } };
	}, [notReady, agent, main, mainRow, subagents, named]);
}

/** The choices rows naming subagents, by conversation. */
function namedOf(rows: readonly SettingRow[]): ReadonlyMap<ConversationKey, SettingRow> {
	const named = new Map<ConversationKey, SettingRow>();
	for (const row of rows) if (row.name !== undefined) named.set(row.conversation, row);
	return named;
}

const NO_SUBAGENTS: readonly Subagent[] = [];

/**
 * The subagents among `rows` (those `named` names), running first, then by last activity: each of `before` whose
 * rows are the same objects kept, and `before` itself when every one is, in its order.
 */
function keptSubagents(
	before: readonly Subagent[],
	rows: readonly ConversationRow[],
	named: ReadonlyMap<ConversationKey, SettingRow>,
): readonly Subagent[] {
	const was = new Map(before.map((each) => [each.row.conversation, each]));
	const made = rows
		.flatMap((row) => {
			const own = named.get(row.conversation);
			if (own === undefined) return [];
			const old = was.get(row.conversation);
			// `named` holds the rows with a name.
			return [old !== undefined && old.own === own && old.row === row ? old : { name: own.name!, own, row }];
		})
		.sort(byWork);
	return made.length === before.length && made.every((each, at) => each === before[at]) ? before : made;
}

/** Running first, then the newest activity first. */
function byWork(a: Subagent, b: Subagent): number {
	const busy = Number(b.row.run.kind === "busy") - Number(a.row.run.kind === "busy");
	return busy !== 0 ? busy : b.row.lastActivityAt - a.row.lastActivityAt;
}
