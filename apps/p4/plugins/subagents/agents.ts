// A session's subagents on the page (target §9 "Subagents"), from its agent thing A as the page holds it once
// (`useSessionAgent`: its choices and its conversations followed): each subagent is a conversation A reports whose
// choices row has a `name` (the session's registry), the running ones first, then by last activity, newest first (every
// view's order: the bar's pills, the list); the archived ones are A's
// `archivedConversations`, followed only while a fold shows them. Nothing here wakes the session's worker.

import { type ListOf, type SessionId, type Watchable, withTicks } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { useWatch } from "@earendil-works/p4/v1/web";
import { useSessionAgent } from "@earendil-works/p4/v1/web/sessions";
import { useMemo } from "react";

/** The session's agent thing as the page holds it. */
type HeldAgent = NonNullable<ReturnType<typeof useSessionAgent>>;

/** One of A's conversations as its worker reports it (the main one, a subagent's), a row of its `conversations` list. */
export type ConversationRow = HeldAgent["conversations"] extends Watchable<ListOf<infer Row>> ? Row : never;

/** One conversation's own choices on A, a row of its `settings` list. */
type SettingRow = HeldAgent["settings"] extends Watchable<ListOf<infer Row>> ? Row : never;

/** A subagent: its name and the choices row naming it, and its conversation as A reports it. */
export type Subagent = { readonly name: string; readonly own: SettingRow; readonly row: ConversationRow };

/** What the page knows of a session's agents: the held agent thing, the main conversation's row, the subagents. */
export type Agents = {
	readonly agent: HeldAgent;
	readonly main: ConversationKey;
	/** The main conversation as A reports it (`undefined` before its worker's first report). */
	readonly mainRow: ConversationRow | undefined;
	/** The subagents not archived, running first, then by last activity (`byWork`). */
	readonly subagents: readonly Subagent[];
	/** The choices rows naming subagents, by conversation (archived ones too): names for any of them. */
	readonly named: ReadonlyMap<ConversationKey, SettingRow>;
};

/** Session `session`'s agents (see the file's head); `undefined` while A, its main conversation or its lists load. */
export function useAgents(session: SessionId): Agents | undefined {
	const agent = useSessionAgent(session);
	const read = withTicks(agent, "read");
	const settings = useWatch(read?.settings);
	const conversations = useWatch(read?.conversations);
	const main = useWatch(read?.main) ?? undefined;
	return useMemo(() => {
		if (agent === undefined || settings === undefined || conversations === undefined || main === undefined)
			return undefined;
		const named = new Map<ConversationKey, SettingRow>();
		for (const row of settings.rows) if (row.name !== undefined) named.set(row.conversation, row);
		const subagents = conversations.rows
			.flatMap((row) => {
				const own = named.get(row.conversation);
				// `named` holds the rows with a name.
				return own === undefined ? [] : [{ name: own.name!, own, row }];
			})
			.sort(byWork);
		return {
			agent,
			main,
			mainRow: conversations.rows.find((row) => row.conversation === main),
			subagents,
			named,
		};
	}, [agent, settings, conversations, main]);
}

/** Running first, then the newest activity first. */
function byWork(a: Subagent, b: Subagent): number {
	const busy = Number(b.row.run.kind === "busy") - Number(a.row.run.kind === "busy");
	return busy !== 0 ? busy : b.row.lastActivityAt - a.row.lastActivityAt;
}
