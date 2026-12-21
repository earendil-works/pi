// The agent thing's tables (target §9, "Agents, ids and data") and each person's recent folders.
// SQL only, nothing cached. Keyed by the agent thing, as every kind's data, the session an indexed column: the worker,
// the runner, the start pass and the sweep name sessions. The things a stored choice names (a location's machine, a
// model's provider) are columns of their own, indexed with the session, so a move's report counts the choices naming a
// thing without reading every row. A stored location has no pattern or bounds (a Windows folder too): the wire's
// `Location` checks it.

import type { EntryId } from "@earendil-works/pi-durable";
import {
	type ColumnsOf,
	EpochMs,
	FolderColumn,
	int,
	json,
	lit,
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
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { type ConversationKey, ToolsAllowlist } from "@earendil-works/pi-roam/v1/harness";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import {
	AgentThingId,
	CompactionOrNull,
	type LocationOrNull,
	ModelChoiceOrNull,
	ReplySchema,
	ROOT_MAIN,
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

/** A location as a column stores it: its folder without pattern or bounds (see `StoredLocationOrNull`). */
export const StoredLocation = obj({ machine: str<MachineId>(), folder: FolderColumn });

/**
 * A location or none as the location columns store it: no pattern or bounds (a column takes none: the wire's
 * `Location` checks them), so a folder in either system's spelling, and a later rule needs no migration.
 */
export const StoredLocationOrNull = union([StoredLocation, nul()]);

/**
 * Every agent thing: its session, when it was made, its session's stand-in name (`standIn`: the make's name when its
 * maker chose none, until the session's first message names it; `""`: none) and its main conversation (`main`:
 * `ROOT_MAIN` at the make, then what `setMain` writes); desired: the model and location new top-level conversations
 * get, and the things they name (`machine`, `provider`: `NO_MACHINE`, `NO_PROVIDER` for none; indexes `by_machine`,
 * `by_provider`); the fence: the incarnation of the worker whose report was applied last (`""` before the first) and
 * that report's `seq`; observed: the main conversation's run, the conversations with work in the foreground (`busy`),
 * whether the session is active (`active`, 1 or 0; see `OpenHarness.active`), the newest message's and answer's times
 * over the top-level conversations, and the next wake (`NO_TIME`: none); `pending`, the start pass's index column: 1
 * while `busy > 0`, the session is active or a wake is set, else 0.
 */
export const Agents = sessionsPlugin.table("agents", {
	version: 1,
	columns: {
		agentThing: AgentThingId,
		session: SessionId,
		createdAt: EpochMs,
		model: json(ModelChoiceOrNull, { version: 1 }),
		location: json(StoredLocationOrNull, { version: 1 }),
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
		standIn: str({ default: "" }),
		main: str<ConversationKey>({ default: ROOT_MAIN }),
		active: int({ default: 0 }),
	},
	key: ["agentThing"],
	indexes: {
		by_session: ["session", "agentThing"],
		pending: ["pending", "agentThing"],
		by_machine: ["machine", "session", "agentThing"],
		by_provider: ["provider", "session", "agentThing"],
	},
});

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
 * (`machine`, `provider`: `NO_MACHINE`, `NO_PROVIDER` for none; indexes `by_machine`, `by_provider`, as on `Agents`);
 * with a subagent's tools allowlist (`tools`, absent: never set; set to an allowlist, or to `null`: everything again),
 * and a subagent's name (`name`, `""`: none, not a subagent; index `by_name`, one subagent per name) with the main
 * conversation's entry a fork read up to (`forkedAt`) and a one-shot subagent's reply schema (`reply`): the session's
 * registry of subagents, which the worker follows as it follows the other choices.
 */
export const Settings = sessionsPlugin.table("settings", {
	version: 1,
	columns: {
		agentThing: AgentThingId,
		conversation: CONVERSATION,
		session: SessionId,
		model: json(choice(ModelChoiceOrNull), { version: 1 }),
		location: json(choice(StoredLocationOrNull), { version: 1 }),
		compaction: json(choice(CompactionOrNull), { version: 1 }),
		machine: NAMED_MACHINE,
		provider: NAMED_PROVIDER,
		tools: opt(json(choice(union([ToolsAllowlist, nul()])), { version: 1 })),
		name: str({ default: "" }),
		forkedAt: opt(int<EntryId>()),
		reply: opt(json(ReplySchema, { version: 1 })),
	},
	key: ["agentThing", "conversation"],
	indexes: {
		by_machine: ["machine", "session", "agentThing", "conversation"],
		by_provider: ["provider", "session", "agentThing", "conversation"],
		by_name: ["agentThing", "name", "conversation"],
	},
});

/** A conversation's choices as stored (see `Settings`). */
export type SettingLine = RowOf<ColumnsOf<typeof Settings>>;

/**
 * One row per conversation of the session (the main one included): made with the session (the main one), at `setMain`
 * and at a subagent's registration, then its name, model, location, run and newest entry's time as the last report
 * naming it said; whether it is an archived subagent (`archived`, 1 while archived: `archiveAgent` the one writer, the
 * one place it is kept), a registered subagent (`subagent`, 1: `addAgent` writes it with the row; never the main
 * conversation) and forked from the main conversation (`forked`, 1: its registration's `forkedAt`). Indexed with the
 * newest first: the worker follows the archived ones (`OwnAgent.archived`, `by_archived`), and the agent thing's
 * `subagents` and `archivedSubagents` each read their own range (`by_subagents`), with no join of the registry on the
 * page.
 */
export const Conversations = sessionsPlugin.table("conversations", {
	version: 1,
	columns: {
		agentThing: AgentThingId,
		conversation: CONVERSATION,
		name: str(),
		model: json(ModelChoiceOrNull, { version: 1 }),
		location: json(StoredLocationOrNull, { version: 1 }),
		run: json(RunState, { version: 1 }),
		lastActivityAt: EpochMs,
		archived: int({ default: 0 }),
		subagent: int({ default: 0 }),
		forked: int({ default: 0 }),
	},
	key: ["agentThing", "conversation"],
	indexes: {
		by_archived: ["agentThing", "archived", "lastActivityAt", "conversation"],
		by_subagents: ["agentThing", "archived", "subagent", "lastActivityAt", "conversation"],
	},
});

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
