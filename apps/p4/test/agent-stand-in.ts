// A session's agent thing (A: the sessions plugin's `AgentKind`) on page stand-ins, for built-in plugins' tests: one
// stand-in for the sessions a world names, each session's A with lists of its own a case sets live, each in the order
// the sessions plugin serves it (`plugins/sessions/store.ts`: the reported conversations and the archived subagents
// newest first, the choices by conversation), and its main conversation a value; its model and location none; its
// methods recorded and answered by the case's `answers`. A starts with its main conversation alone, idle. The rows a
// subagent's registration and work make are `reportedRow`'s and `nameSetting`'s, as the sessions plugin writes them
// (`agent-stand-in.test.ts` holds them against a real server's).

import { constant, type EpochMs, ordered, type SessionId } from "@earendil-works/p4/v1";
import type { ConversationKey, Location } from "@earendil-works/p4/v1/harness";
import { AgentKind, ConversationInfo, ConversationSetting } from "@earendil-works/p4/v1/sessions";
import { ids, ROOT_CONVERSATION } from "@earendil-works/p4/v1/testing";
import {
	type StandIn,
	type StandInList,
	type StandInValue,
	standIn,
	standInRows,
	standInValue,
} from "@earendil-works/p4/v1/testing/page";

/** A's reported conversations (and its archived subagents) in the sessions plugin's order: newest first. */
export const ConversationOrder = ordered(ConversationInfo, {
	key: ["conversation"],
	order: ["lastActivityAt"],
	direction: "desc",
});

/** A's conversations' own choices in the sessions plugin's order: by conversation. */
export const SettingOrder = ordered(ConversationSetting, { key: ["conversation"] });

/** Session `session`'s agent thing. */
export function agentOf(session: SessionId) {
	return ids.thing(`agent-${session}`, AgentKind);
}

/**
 * Conversation `conversation`'s row as A reports it, named `name`, idle, with no model of its own, working at
 * `location` (the session's: none on stand-ins), last active at `at`.
 */
export function reportedRow(
	conversation: ConversationKey,
	name: string,
	at: number,
	location: Location | null = null,
): ConversationInfo {
	return { conversation, name, model: null, location, run: { kind: "idle" }, lastActivityAt: at as EpochMs };
}

/** A subagent's choice its registration writes: its name. */
export function nameSetting(conversation: ConversationKey, name: string): ConversationSetting {
	return { conversation, name };
}

/** A session's A: its lists and its main conversation, each set live by the case. */
export type AgentLists = {
	/** The reported conversations not archived (`conversations`). */
	readonly conversations: StandInList<typeof ConversationInfo>;
	/** The archived subagents (`archivedConversations`). */
	readonly archived: StandInList<typeof ConversationInfo>;
	/** The conversations' own choices (`settings`). */
	readonly settings: StandInList<typeof ConversationSetting>;
	/** The main conversation (`main`). */
	readonly main: StandInValue<ConversationKey | null>;
};

/** The sessions' agent things on page stand-ins (see the file's head). */
export type AgentsStandIn = {
	/** What the page's `serve` takes. */
	readonly standIns: readonly StandIn[];
	/** Session `session`'s A (one the world named). */
	lists(session: SessionId): AgentLists;
};

/** The agent things of `sessions` (see the file's head). */
export function agentsStandIn(sessions: readonly SessionId[]): AgentsStandIn {
	const bySession = new Map<SessionId, AgentLists>();
	const byThing = new Map<string, AgentLists>();
	for (const [at, session] of sessions.entries()) {
		const lists: AgentLists = {
			conversations: standInRows(`agent-${at}-conversations`, ConversationOrder, [
				reportedRow(ROOT_CONVERSATION, "main", 1),
			]),
			archived: standInRows(`agent-${at}-archived`, ConversationOrder, []),
			settings: standInRows(`agent-${at}-settings`, SettingOrder, []),
			main: standInValue<ConversationKey | null>(ROOT_CONVERSATION),
		};
		bySession.set(session, lists);
		byThing.set(agentOf(session), lists);
	}
	const lists = [...bySession.values()];
	return {
		standIns: [
			...lists.flatMap(({ conversations, archived, settings }) => [conversations, archived, settings]),
			standIn(AgentKind, ({ thing, self, answer }) => {
				const of = byThing.get(thing)!;
				return {
					conversations: of.conversations.list(self, "conversations").value,
					archivedConversations: of.archived.list(self, "archivedConversations").value,
					settings: of.settings.list(self, "settings").value,
					model: constant(null),
					location: constant(null),
					main: of.main.watch(self),
					setModel: (args, ctx) => answer("setModel", args, ctx),
					moveLocation: (args, ctx) => answer("moveLocation", args, ctx),
					setCompaction: (args, ctx) => answer("setCompaction", args, ctx),
					setMain: (args, ctx) => answer("setMain", args, ctx),
					addAgent: (args, ctx) => answer("addAgent", args, ctx),
					setTools: (args, ctx) => answer("setTools", args, ctx),
					archiveAgent: (args, ctx) => answer("archiveAgent", args, ctx),
				};
			}),
		],
		lists: (session) => bySession.get(session)!,
	};
}
