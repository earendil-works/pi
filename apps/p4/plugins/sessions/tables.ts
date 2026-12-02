// The agent thing's tables (target §9, "Agents, ids and data"): one row per agent thing (the session's desired model and
// location, the report fence, the observed run and times, the next wake), one row per conversation with a choice of
// its own, and one row per conversation the worker reported. Keyed by the agent thing, as every kind's data (target
// §4), the session an indexed column: the worker, the runner, the waker and the sweep name sessions. SQL only, nothing
// cached. Version 1 in p4's own data directory; until p4's first lasting deploy they change in place.

import { defineTable, int, json, lit, obj, type RowOf, type Schema, str, union } from "@earendil-works/p4/v1";
import { CompactionOrNull, LocationOrNull, ModelChoiceOrNull, RunState } from "./contract.ts";

/** An agent thing's columns (see `Agents`). */
const AGENT_COLUMNS = {
	agent: str(),
	session: str(),
	createdAt: int(),
	model: json(ModelChoiceOrNull, { version: 1 }),
	location: json(LocationOrNull, { version: 1 }),
	incarnation: str(),
	seq: int(),
	run: json(RunState, { version: 1 }),
	busy: int(),
	working: int(),
	waiting: int(),
	lastMessage: int(),
	answeredAt: int(),
	wakeAt: int(),
};

/** An agent thing's row as stored (see `Agents`). */
export type AgentLine = RowOf<typeof AGENT_COLUMNS>;

/**
 * Every agent thing: its session, when it was made; desired: the model and location new top-level conversations get;
 * the fence: the incarnation of the worker whose report was applied last (`""` before the first) and that report's
 * `seq`; observed: the main conversation's run, the conversations with work in the foreground (`busy`; `working` is
 * `busy > 0`, 1 or 0, the waker's index column), the conversations waiting for someone
 * (`waiting`), the newest message's and answer's times over the top-level conversations, and the next wake (`0`: none).
 */
export const Agents = defineTable("sessions.agents", {
	version: 1,
	columns: AGENT_COLUMNS,
	key: ["agent"],
	indexes: { by_session: ["session"], working: ["working", "agent"], by_wake: ["wakeAt", "agent"] },
});

/** A conversation's own choice as stored: never set, or set (to a value, `null` included: cleared). */
function choice<T>(value: Schema<T>) {
	return union([obj({ kind: lit("unset") }), obj({ kind: lit("set"), value })]);
}

/** A conversation's own choice as stored (see `choice`). */
export type Choice<T> = { readonly kind: "unset" } | { readonly kind: "set"; readonly value: T };

/** A conversation's choices' columns (see `Settings`). */
const SETTING_COLUMNS = {
	agent: str(),
	conversation: str(),
	model: json(choice(ModelChoiceOrNull), { version: 1 }),
	location: json(choice(LocationOrNull), { version: 1 }),
	compaction: json(choice(CompactionOrNull), { version: 1 }),
};

/** A conversation's choices as stored (see `Settings`). */
export type SettingLine = RowOf<typeof SETTING_COLUMNS>;

/**
 * One row per conversation with a choice of its own (decision 127: it goes when its conversation ends): its model,
 * location and compaction, each never set or set (a set `null`: cleared, so it follows its owner or the run settings
 * again, and a clear reaches a worker at its first follow too).
 */
export const Settings = defineTable("sessions.settings", {
	version: 1,
	columns: SETTING_COLUMNS,
	key: ["agent", "conversation"],
});

/**
 * One row per conversation the worker reported (the main one included): its name, model, location, run and newest
 * entry's time, as the last report naming it said. Index `by_activity`: an agent thing's conversations newest first.
 */
export const Conversations = defineTable("sessions.conversations", {
	version: 1,
	columns: {
		agent: str(),
		conversation: str(),
		name: str(),
		model: json(ModelChoiceOrNull, { version: 1 }),
		location: json(LocationOrNull, { version: 1 }),
		run: json(RunState, { version: 1 }),
		lastActivity: int(),
	},
	key: ["agent", "conversation"],
	indexes: { by_activity: ["agent", "lastActivity", "conversation"] },
});
