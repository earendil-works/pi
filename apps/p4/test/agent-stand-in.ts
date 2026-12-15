// A session's agent thing (A: the sessions plugin's `AgentKind`) on page stand-ins, for built-in plugins' tests: one
// stand-in for the sessions a world names, each session's A with lists of its own a case sets live, each in the order
// the sessions plugin serves it (`plugins/sessions/store.ts`: the reported conversations, the subagents and the archived
// ones newest first, the choices by conversation), and its main conversation a value; its model and location none; its
// methods recorded and answered by the case's `answers`; each conversation's choice (`ConversationChoice`) made of those
// lists as the server makes it of its rows. A starts with its main conversation alone, idle; with `opens`, it loads
// until that settles. A case writes A as the sessions plugin does, through `register`, `report`, `archive` and
// `setMain` (a subagent's registration, the worker's reports, an archive or restore, a switch of main), which keep the
// lists and the choices together (a plain member such as a choice may not read a list: the writes make the choices
// too); the rows they make are held against a real server's in `agent-stand-in.test.ts`.

import { allow, constant, type EpochMs, ordered, type SessionId } from "@earendil-works/p4/v1";
import type { ConversationKey, Location, ModelChoice } from "@earendil-works/p4/v1/harness";
import {
	AgentKind,
	ConversationChoice,
	ConversationInfo,
	ConversationSetting,
	SubagentRow,
} from "@earendil-works/p4/v1/sessions";
import { ids, ROOT_CONVERSATION } from "@earendil-works/p4/v1/testing";
import {
	type StandIn,
	type StandInList,
	type StandInValue,
	standIn,
	standInRows,
	standInValue,
} from "@earendil-works/p4/v1/testing/page";
import type { EntryId } from "@earendil-works/pi-durable";

/** A's reported conversations in the sessions plugin's order: newest first. */
export const ConversationOrder = ordered(ConversationInfo, {
	key: ["conversation"],
	order: ["lastActivityAt"],
	direction: "desc",
});

/** A's subagents (and its archived ones) in the sessions plugin's order: newest first. */
export const SubagentOrder = ordered(SubagentRow, {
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

/** One conversation's choice as `ConversationChoice` serves it. */
export type Choice = { readonly model: ModelChoice | null; readonly name: string | null; readonly archived: boolean };

/** A session's A: its lists and its main conversation, each set live by the case, and the writes that set them. */
export type AgentLists = {
	/** The reported conversations not archived (`conversations`). */
	readonly conversations: StandInList<typeof ConversationInfo>;
	/** The registered subagents not archived (`subagents`). */
	readonly subagents: StandInList<typeof SubagentRow>;
	/** The archived subagents (`archivedSubagents`). */
	readonly archived: StandInList<typeof SubagentRow>;
	/** The conversations' own choices (`settings`). */
	readonly settings: StandInList<typeof ConversationSetting>;
	/** The main conversation (`main`; set by `setMain`). */
	readonly main: StandInValue<ConversationKey | null>;
	/** Each conversation's choice, by key, as `ConversationChoice` serves it (made by the writes). */
	readonly choices: StandInValue<Readonly<Record<string, Choice>>>;
	/**
	 * Registers subagent `conversation` named `name` (forked from the main conversation up to `forkedAt`, when given) as
	 * `addAgent` does: its name its choice, its row listed from then on, not reported yet.
	 */
	register(conversation: ConversationKey, name: string, forkedAt?: EntryId): void;
	/** The worker's report of `rows`: each its conversation's row, archived or not, a new one listed not archived. */
	report(rows: readonly ConversationInfo[]): void;
	/** Archives subagent `conversation` (`archived`), or restores it, as `archiveAgent` does: its row moves. */
	archive(conversation: ConversationKey, archived?: boolean): void;
	/** Makes `conversation` the main one, as `setMain` does. */
	setMain(conversation: ConversationKey): void;
	/** Conversation `conversation`'s choice, as the server makes it of the rows. */
	choice(conversation: ConversationKey): Choice;
};

/** A session's A, its lists' sources named after `name` (unique among the page's sources; see the file's head). */
export function agentLists(name: string): AgentLists {
	const conversations = standInRows(`${name}-conversations`, ConversationOrder, [
		reportedRow(ROOT_CONVERSATION, "main", 1),
	]);
	const subagents = standInRows(`${name}-subagents`, SubagentOrder, []);
	const archived = standInRows(`${name}-archived`, SubagentOrder, []);
	const settings = standInRows(`${name}-settings`, SettingOrder, []);
	const main = standInValue<ConversationKey | null>(ROOT_CONVERSATION);
	const choices = standInValue<Readonly<Record<string, Choice>>>({});
	const choice = (conversation: ConversationKey) =>
		choiceOf(conversation, main.value, settings.rows, conversations.rows, archived.rows);
	// Every conversation A knows of: listed, archived, or with a choice of its own.
	const refresh = () => {
		const keys = new Set([
			...conversations.rows.map((row) => row.conversation),
			...archived.rows.map((row) => row.conversation),
			...settings.rows.map((row) => row.conversation),
		]);
		choices.set(Object.fromEntries([...keys].map((key) => [key, choice(key)])));
	};
	// The registered subagents, and whether each was forked (its row's `forked`, the registration's alone).
	const forked = new Map<ConversationKey, boolean>();
	const subagentOf = (row: ConversationInfo): SubagentRow => ({ ...row, forked: forked.get(row.conversation)! });
	const listed = (rows: readonly ConversationInfo[]) => {
		conversations.set(rows);
		subagents.set(rows.filter((row) => forked.has(row.conversation)).map(subagentOf));
		refresh();
	};
	refresh();
	return {
		conversations,
		subagents,
		archived,
		settings,
		main,
		choices,
		register: (conversation, name, forkedAt) => {
			forked.set(conversation, forkedAt !== undefined);
			settings.set([
				...settings.rows,
				{ ...nameSetting(conversation, name), ...(forkedAt === undefined ? {} : { forkedAt }) },
			]);
			listed([...conversations.rows, reportedRow(conversation, name, 0)]);
		},
		report: (rows) => {
			const by = new Map(rows.map((row) => [row.conversation, row]));
			archived.set(
				archived.rows.map((row) => (by.has(row.conversation) ? subagentOf(by.get(row.conversation)!) : row)),
			);
			const kept = conversations.rows.filter((row) => !by.has(row.conversation));
			const inArchive = new Set(archived.rows.map((row) => row.conversation));
			listed([...kept, ...rows.filter((row) => !inArchive.has(row.conversation))]);
		},
		archive: (conversation, archive = true) => {
			if (archive) {
				const row = conversations.rows.find((each) => each.conversation === conversation)!;
				archived.set([...archived.rows, subagentOf(row)]);
				listed(conversations.rows.filter((each) => each !== row));
			} else {
				const { forked: _forked, ...row } = archived.rows.find((each) => each.conversation === conversation)!;
				archived.set(archived.rows.filter((each) => each.conversation !== conversation));
				listed([...conversations.rows, row]);
			}
		},
		setMain: (conversation) => {
			main.set(conversation);
			refresh();
		},
		choice,
	};
}

/**
 * Conversation `conversation`'s choice made of A's rows as `conversation-choice.ts` makes it: its own model, else the
 * session's for the main conversation (`main`; none on stand-ins), else the model its worker reported; its registered
 * name; whether it is archived.
 */
function choiceOf(
	conversation: ConversationKey,
	main: ConversationKey | null,
	settings: readonly ConversationSetting[],
	conversations: readonly ConversationInfo[],
	archived: readonly SubagentRow[],
): Choice {
	const own = settings.find((row) => row.conversation === conversation);
	const shelved = archived.find((row) => row.conversation === conversation);
	const seen = shelved ?? conversations.find((row) => row.conversation === conversation);
	const followed = conversation === main ? null : (seen?.model ?? null);
	return {
		model: own?.model !== undefined ? own.model : followed,
		name: own?.name ?? null,
		archived: shelved !== undefined,
	};
}

/**
 * Registers `count` subagents on `lists` (`2`, `3`, … named `agent-1`, `agent-2`, …) and reports them idle, each newer
 * than the one before, the main conversation the oldest: the rows, main's first.
 */
export function withSubagents(lists: AgentLists, count: number): readonly ConversationInfo[] {
	const rows = [
		reportedRow(ROOT_CONVERSATION, "main", 1),
		...Array.from({ length: count }, (_, at) =>
			reportedRow(ids.conversation(String(at + 2)), `agent-${at + 1}`, at + 2),
		),
	];
	for (const { conversation, name } of rows.slice(1)) lists.register(conversation, name);
	lists.report(rows);
	return rows;
}

/** The sessions' agent things on page stand-ins (see the file's head). */
export type AgentsStandIn = {
	/** What the page's `serve` takes. */
	readonly standIns: readonly StandIn[];
	/** Session `session`'s A (one the world named). */
	lists(session: SessionId): AgentLists;
};

/** A conversation A doesn't know of: no choice, no name, not archived. */
const UNKNOWN: Choice = { model: null, name: null, archived: false };

/** The agent things of `sessions` (see the file's head), each loading until `opens` settles when given. */
export function agentsStandIn(sessions: readonly SessionId[], opens?: Promise<void>): AgentsStandIn {
	const bySession = new Map<SessionId, AgentLists>();
	const byThing = new Map<string, AgentLists>();
	for (const [at, session] of sessions.entries()) {
		const lists = agentLists(`agent-${at}`);
		bySession.set(session, lists);
		byThing.set(agentOf(session), lists);
	}
	const lists = [...bySession.values()];
	return {
		standIns: [
			...lists.flatMap(({ conversations, subagents, archived, settings }) => [
				conversations,
				subagents,
				archived,
				settings,
			]),
			standIn(AgentKind, ({ thing, self, answer }) => {
				if (opens !== undefined)
					self.open(
						async () => {
							await opens;
							return true;
						},
						() => {},
					);
				const of = byThing.get(thing)!;
				return {
					conversations: of.conversations.list(self, "conversations").value,
					subagents: of.subagents.list(self, "subagents").value,
					archivedSubagents: of.archived.list(self, "archivedSubagents").value,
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
			{
				serve: (host) =>
					host.serve(
						ConversationChoice,
						({ session, conversation }, _principal, _admitted, self) => {
							const choice = self.derive(
								[bySession.get(session)!.choices.watch(self)],
								([all]) => all[conversation] ?? UNKNOWN,
							);
							return {
								model: self.derive([choice], ([{ model }]) => model),
								name: self.derive([choice], ([{ name }]) => name),
								archived: self.derive([choice], ([{ archived }]) => archived),
							};
						},
						{ admit: () => constant(allow({})) },
					),
			},
		],
		lists: (session) => bySession.get(session)!,
	};
}
