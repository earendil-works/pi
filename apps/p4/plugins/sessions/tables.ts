// The agent thing's tables (target §9, "Agents, ids and data") and each person's recent folders.
// SQL only, nothing cached. Keyed by the agent thing, as every kind's data, the session an indexed column: the worker,
// the runner, the start pass and the sweep name sessions. The things a stored choice names (a location's machine, a
// model's provider) are columns of their own, indexed with the session, so a move's report counts the choices naming a
// thing without reading every row. A stored location has no pattern or bounds (a Windows folder too): the wire's
// `Location` checks it.

import {
	type ColumnsOf,
	EpochMs,
	evolveTable,
	FolderColumn,
	int,
	json,
	lit,
	ne,
	nul,
	obj,
	opt,
	PersonId,
	type RowOf,
	type Schema,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { type ConversationKey, ToolsAllowlist } from "@earendil-works/p4/v1/harness";
import type { ProviderId } from "@earendil-works/p4/v1/providers";
import type { EntryId } from "@earendil-works/pi-durable";
import {
	AgentThingId,
	CompactionOrNull,
	type LocationOrNull,
	ModelChoiceOrNull,
	ReplySchema,
	RunState,
} from "./contract.ts";
import { sessionsPlugin } from "./plugin.ts";

/** A thing a choice names, as its column stores it: a machine's or a provider's id, `""` for none. */
const NAMED_MACHINE = str<MachineId>();
const NAMED_PROVIDER = str<ProviderId>();

/** No machine named (a choice of no location): the `machine` columns' none. */
export const NO_MACHINE = "" as MachineId;

/** No provider named (a choice of no model): the `provider` columns' none. */
export const NO_PROVIDER = "" as ProviderId;

/** A conversation's key in a column (a column takes no pattern: `ConversationKey`'s is checked at the wire). */
const CONVERSATION = str<ConversationKey>();

/**
 * A location or none as the location columns' version 1 stored it, frozen: a POSIX folder only. The session
 * defaults' version 1 stored it too (`defaults.ts`).
 */
export const LocationOrNullV1 = union([
	obj({
		machine: str<MachineId>({ min: 1, max: 200 }),
		folder: str({ min: 1, max: 4096, pattern: "^/" }),
	}),
	nul(),
]);

/** A location as a column stores it: its folder without pattern or bounds (see `StoredLocationOrNull`). */
export const StoredLocation = obj({ machine: str<MachineId>(), folder: FolderColumn });

/**
 * A location or none as the location columns store it from version 2: no pattern or bounds (a column takes none: the
 * wire's `Location` checks them), so a folder in either system's spelling, and a later rule needs no migration.
 */
export const StoredLocationOrNull = union([StoredLocation, nul()]);

/** The location columns' version 2 over `schema` (one holding `StoredLocationOrNull`); a version 1 cell is one already. */
function locationColumn<T>(schema: Schema<T>) {
	// A version 1 cell passed its stricter schema when it was written: a value of this one too.
	return json(schema, { version: 2, migrate: (old) => old as T });
}

/**
 * Every agent thing, as version 1 stored it (its versions' base; `Agents` is the current version): its session, when
 * it was made; desired: the model and location new top-level conversations get, and the things they name (`machine`,
 * `provider`: `NO_MACHINE`, `NO_PROVIDER` for none; indexes `by_machine`, `by_provider`); the fence: the incarnation of
 * the worker whose report was applied last (`""` before the first) and that report's `seq`; observed: the main
 * conversation's run, the conversations with work in the foreground (`busy`), the newest message's and answer's times
 * over the top-level conversations, and the next wake (`NO_TIME`: none); `pending`, the start pass's index column: 1
 * while `busy > 0` or a wake is set, else 0.
 */
export const AgentsV1 = sessionsPlugin.table("agents", {
	version: 1,
	columns: {
		agentThing: AgentThingId,
		session: SessionId,
		createdAt: EpochMs,
		model: json(ModelChoiceOrNull, { version: 1 }),
		location: json(LocationOrNullV1, { version: 1 }),
		machine: NAMED_MACHINE,
		provider: NAMED_PROVIDER,
		incarnation: str(),
		seq: int(),
		run: json(RunState, { version: 1 }),
		busy: int(),
		pending: int(),
		lastMessageAt: EpochMs,
		answeredAt: EpochMs,
		wakeAt: EpochMs,
	},
	key: ["agentThing"],
	indexes: {
		by_session: ["session", "agentThing"],
		pending: ["pending", "agentThing"],
		by_machine: ["machine", "session", "agentThing"],
		by_provider: ["provider", "session", "agentThing"],
	},
});

/**
 * Every agent thing (see `AgentsV1`), version 2: with its session's stand-in name (`standIn`: the make's name when its
 * maker chose none, until the session's first message names it; `""`: none, so the rows version 1 stored, whose names
 * nobody marked a stand-in, are never renamed).
 */
export const AgentsV2 = evolveTable(AgentsV1, (t) => t.add("standIn", str({ default: "" })));

/**
 * Durable's root conversation's key (its id is always 1): a new session's main conversation, and that of every session
 * whose row `Agents` version 1 or 2 stored (those name no main: theirs is the root).
 */
export const ROOT_MAIN = "1" as ConversationKey;

/**
 * Every agent thing (see `AgentsV1`), version 3: with the session's main conversation (`main`: `ROOT_MAIN` at the
 * make, then what `setMain` writes; the rows version 2 stored keep the root, their only main).
 */
export const AgentsV3 = evolveTable(AgentsV2, (t) => t.add("main", str<ConversationKey>({ default: ROOT_MAIN })));

/** Every agent thing (see `AgentsV1`), version 4: its location in either system's spelling (`locationColumn`). */
export const AgentsV4 = evolveTable(AgentsV3, (t) => t.json("location", locationColumn(StoredLocationOrNull)));

/**
 * Every agent thing (see `AgentsV1`), version 5: `active` (1 or 0; see `OpenHarness.active`), which makes the row
 * `pending` as well. The rows version 4 stored are 0 (their `pending` stays as it was: their worker's next report
 * writes both).
 */
export const Agents = evolveTable(AgentsV4, (t) => t.add("active", int({ default: 0 })));

/** An agent thing's row as stored (see `Agents`). */
export type AgentLine = RowOf<ColumnsOf<typeof Agents>>;

/** A conversation's own choice as stored: never set, or set (to a value, `null` included: cleared). */
function choice<T>(value: Schema<T>) {
	return union([obj({ kind: lit("unset") }), obj({ kind: lit("set"), value })]);
}

/** A conversation's own choice as stored (see `choice`). */
export type Choice<T> = { readonly kind: "unset" } | { readonly kind: "set"; readonly value: T };

/**
 * One row per conversation with a choice of its own (it goes when its conversation ends): its session,
 * its model, location and compaction, each never set or set (a set `null`: cleared, so it follows its owner or the run
 * settings again, and a clear reaches a worker at its first follow too), and the things a set model and location name
 * (`machine`, `provider`: `NO_MACHINE`, `NO_PROVIDER` for none; indexes `by_machine`, `by_provider`, as on `Agents`).
 */
export const SettingsV1 = sessionsPlugin.table("settings", {
	version: 1,
	columns: {
		agentThing: AgentThingId,
		conversation: CONVERSATION,
		session: SessionId,
		model: json(choice(ModelChoiceOrNull), { version: 1 }),
		location: json(choice(LocationOrNullV1), { version: 1 }),
		compaction: json(choice(CompactionOrNull), { version: 1 }),
		machine: NAMED_MACHINE,
		provider: NAMED_PROVIDER,
	},
	key: ["agentThing", "conversation"],
	indexes: {
		by_machine: ["machine", "session", "agentThing", "conversation"],
		by_provider: ["provider", "session", "agentThing", "conversation"],
	},
});

/**
 * One row per conversation with a choice of its own (see `SettingsV1`), version 2: with a subagent's tools allowlist
 * (`tools`, absent: never set; set to an allowlist, or to `null`: everything again), and a subagent's name (`name`,
 * `""`: none, not a subagent; index `by_name`, one subagent per name) with the main conversation's entry a fork read up
 * to (`forkedAt`) and a one-shot subagent's reply schema (`reply`): the session's registry of subagents, which the
 * worker follows as it follows the other choices.
 */
export const SettingsV2 = evolveTable(SettingsV1, (t) =>
	t
		.add("tools", opt(json(choice(union([ToolsAllowlist, nul()])), { version: 1 })))
		.add("name", str({ default: "" }))
		.add("forkedAt", opt(int<EntryId>()))
		.add("reply", opt(json(ReplySchema, { version: 1 })))
		.index("by_name", ["agentThing", "name", "conversation"]),
);

/**
 * One row per conversation with a choice of its own (see `SettingsV1`), version 3: its location in either system's
 * spelling (`locationColumn`).
 */
export const Settings = evolveTable(SettingsV2, (t) =>
	t.json("location", locationColumn(choice(StoredLocationOrNull))),
);

/** A conversation's choices as stored (see `Settings`). */
export type SettingLine = RowOf<ColumnsOf<typeof Settings>>;

/**
 * One row per conversation the worker reported (the main one included): its name, model, location, run and newest
 * entry's time, as the last report naming it said. Index `by_activity`: an agent thing's conversations newest first.
 */
export const ConversationsV1 = sessionsPlugin.table("conversations", {
	version: 1,
	columns: {
		agentThing: AgentThingId,
		conversation: CONVERSATION,
		name: str(),
		model: json(ModelChoiceOrNull, { version: 1 }),
		location: json(LocationOrNullV1, { version: 1 }),
		run: json(RunState, { version: 1 }),
		lastActivityAt: EpochMs,
	},
	key: ["agentThing", "conversation"],
	indexes: { by_activity: ["agentThing", "lastActivityAt", "conversation"] },
});

/**
 * One row per conversation of the session (see `ConversationsV1`), version 2: made with the session (the main one), at
 * `setMain` and at a subagent's registration, its observed columns then updated by the worker's reports; whether it is
 * an archived subagent (`archived`, 1 while archived: `archiveAgent` the one writer, the one place it is kept), indexed
 * with the newest first, so the agent thing's `conversations` and `archivedConversations` each read their own range
 * (`by_archived`) and the worker follows the archived ones (`OwnAgent.archived`).
 */
export const ConversationsV2 = evolveTable(ConversationsV1, (t) =>
	t
		.add("archived", int({ default: 0 }))
		.dropIndex("by_activity")
		.index("by_archived", ["agentThing", "archived", "lastActivityAt", "conversation"]),
);

/**
 * One row per conversation of the session (see `ConversationsV2`), version 3: its location in either system's
 * spelling (`locationColumn`).
 */
export const ConversationsV3 = evolveTable(ConversationsV2, (t) =>
	t.json("location", locationColumn(StoredLocationOrNull)),
);

/**
 * One row per conversation of the session (see `ConversationsV3`), version 4: whether it is a registered subagent
 * (`subagent`, 1: `addAgent` writes it with the row; never the main conversation) and whether it was forked from the
 * main conversation (`forked`, 1: its registration's `forkedAt`), indexed (`by_subagents`, newest first) so the agent
 * thing's `subagents` and `archivedSubagents` each read their own range, with no join of the registry on the page.
 *
 * The data step reads only the row itself (a table's step sees no other table, so not `Settings`' registry), as one
 * update:
 * - `subagent` is 1 for every row not named `MAIN_NAME`. Exact for every row the writers make: the main conversation's
 *   row is named `MAIN_NAME` (`setMain` puts it so, the reporter reports main so from its first version); a registered
 *   subagent's row has its registry name (`addAgent` puts it, reports keep it, archived or not), and no subagent takes
 *   `MAIN_NAME` (`addAgent` refuses it); a former main keeps `MAIN_NAME` until a whole report removes its row.
 * - Not exact for a row whose name is not `MAIN_NAME` yet which the registry doesn't name: a subagent a reporter
 *   reported while the subagents plugin kept the registry itself, or any other conversation neither main nor
 *   registered. Such a row is stale already: `ended` removes it at its session's next
 *   whole report (a worker's first report is whole); until then it shows as a subagent. Old data doesn't matter while p4
 *   is an ephemeral test instance, so no pass over the registry runs for it.
 * - `forked` is 0 for every older row: a subagent forked before this version shows no ⑂ (its `forkedAt` stays in
 *   `Settings`).
 */
export const Conversations = evolveTable(ConversationsV3, (t) =>
	t
		.add("subagent", int({ default: 0 }))
		.add("forked", int({ default: 0 }))
		// `MAIN_NAME` as this version stored it: a shipped step never changes. One statement, no row read into memory.
		.update({ where: (row) => ne(row.name, "main"), set: { subagent: 1 } })
		.index("by_subagents", ["agentThing", "archived", "subagent", "lastActivityAt", "conversation"]),
);

/**
 * A person's recent folders (the picker's Recent): one row per person, machine and folder a session they made or moved
 * worked in, with when (`usedAt`); index `by_used`, a person's folders on a machine newest first. At most
 * `RECENT_FOLDERS` per person and machine: each write past them removes the oldest.
 */
export const Recent = sessionsPlugin.table("recent", {
	version: 1,
	columns: { person: PersonId, machine: str<MachineId>(), folder: FolderColumn, usedAt: EpochMs },
	key: ["person", "machine", "folder"],
	indexes: { by_used: ["person", "machine", "usedAt", "folder"] },
});

/** How many recent folders a person keeps per machine: what the picker's Recent shows. */
export const RECENT_FOLDERS = 5;

/** The thing a location names: its machine (`NO_MACHINE`: none), its row's `machine` column. */
export function machineOf(location: Static<typeof LocationOrNull>): MachineId {
	return location?.machine ?? NO_MACHINE;
}

/** The thing a model choice names: its provider (`NO_PROVIDER`: none), its row's `provider` column. */
export function providerOf(model: Static<typeof ModelChoiceOrNull>): ProviderId {
	return model?.provider ?? NO_PROVIDER;
}
