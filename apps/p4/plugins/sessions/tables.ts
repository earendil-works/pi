// The agent thing's tables (target §9, "Agents, ids and data"): one row per agent thing (the session's desired model
// and location, the report fence, the observed run and times, the next wake), one row per conversation with a choice of
// its own, and one row per conversation the worker reported. Keyed by the agent thing, as every kind's data (target
// §4), the session an indexed column: the worker, the runner, the start pass and the sweep name sessions. The things a
// stored choice names (a location's machine, a model's provider) are columns of their own too, indexed with the
// session, so a move's report counts the choices naming a thing without reading every row (`references.ts`). SQL only,
// nothing cached. Version 2 of each names the agent thing `agentThing` and its times `<event>At`, and stores a busy
// run's start as `startedAt` (version 1 is each one's history base).

import {
	type ConversationKey,
	defineTable,
	EpochMs,
	evolveTable,
	int,
	type JsonValue,
	json,
	lit,
	type MachineId,
	obj,
	opt,
	type ProviderId,
	type RowOf,
	type Schema,
	SessionId,
	type Static,
	str,
	type TableDefinition,
	union,
} from "@earendil-works/p4/v1";
import { AgentThingId, CompactionOrNull, LocationOrNull, ModelChoiceOrNull, RunState, Step } from "./contract.ts";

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
 * A run as version 1 of the `run` cells stored it (`RunState` then): a busy run's start as `since` (version 2:
 * `startedAt`). Kept as it was: version 1's tables record its fingerprint.
 */
const RunStateV1 = union([
	obj({ kind: lit("busy"), work: opt(obj({ since: int<EpochMs>({ min: 0 }), rounds: int({ min: 0 }), step: Step })) }),
	obj({ kind: lit("failed"), reason: str({ max: 200 }), detail: opt(str()) }),
	obj({ kind: lit("stopped"), reason: opt(str({ max: 200 })) }),
	obj({ kind: lit("idle") }),
]);

/** A `run` cell of version 1 in version 2's shape: a busy run's `since` is its `startedAt`. */
function runFromV1(old: JsonValue): RunState {
	// Cast: version 1 is the only older one, and its cells were checked against `RunStateV1` when written.
	const run = old as unknown as Static<typeof RunStateV1>;
	if (run.kind !== "busy") return run;
	if (run.work === undefined) return { kind: "busy" };
	const { since, ...work } = run.work;
	return { kind: "busy", work: { ...work, startedAt: since } };
}

/** Version 2 of a `run` column: a busy run's start is `startedAt`. */
const RUN_V2 = json(RunState, { version: 2, migrate: runFromV1 });

/** Version 1 of `Agents` (its history base). */
export const AgentsV1 = defineTable("sessions.agents", {
	version: 1,
	columns: {
		agent: AgentThingId,
		session: SessionId,
		createdAt: EpochMs,
		model: json(ModelChoiceOrNull, { version: 1 }),
		location: json(LocationOrNull, { version: 1 }),
		machine: NAMED_MACHINE,
		provider: NAMED_PROVIDER,
		incarnation: str(),
		seq: int(),
		run: json(RunStateV1, { version: 1 }),
		busy: int(),
		pending: int(),
		lastMessage: EpochMs,
		answeredAt: EpochMs,
		wakeAt: EpochMs,
	},
	key: ["agent"],
	indexes: {
		by_session: ["session", "agent"],
		pending: ["pending", "agent"],
		by_machine: ["machine", "session", "agent"],
		by_provider: ["provider", "session", "agent"],
	},
});

/**
 * Every agent thing: its session, when it was made; desired: the model and location new top-level conversations get,
 * and the things they name (`machine`, `provider`: `NO_MACHINE`, `NO_PROVIDER` for none; indexes `by_machine`,
 * `by_provider`); the fence: the incarnation of the worker whose report was applied last (`""` before the first) and
 * that report's `seq`; observed: the main conversation's run, the conversations with work in the foreground (`busy`),
 * the newest message's and answer's times over the top-level conversations, and the next wake (`NO_TIME`: none);
 * `pending`, the start pass's index column: 1 while `busy > 0` or a wake is set, else 0. Version 2: the agent thing is
 * `agentThing` (was `agent`), the newest message's time `lastMessageAt` (was `lastMessage`), a busy run's start
 * `startedAt`.
 */
export const Agents = evolveTable(AgentsV1, (t) =>
	t.rename("agent", "agentThing").rename("lastMessage", "lastMessageAt").json("run", RUN_V2),
);

/** An agent thing's row as stored (see `Agents`). */
export type AgentLine = RowOf<ColumnsOf<typeof Agents>>;

/** The columns of table definition `D`. */
type ColumnsOf<D> = D extends TableDefinition<infer C, readonly string[]> ? C : never;

/** A conversation's own choice as stored: never set, or set (to a value, `null` included: cleared). */
function choice<T>(value: Schema<T>) {
	return union([obj({ kind: lit("unset") }), obj({ kind: lit("set"), value })]);
}

/** A conversation's own choice as stored (see `choice`). */
export type Choice<T> = { readonly kind: "unset" } | { readonly kind: "set"; readonly value: T };

/** Version 1 of `Settings` (its history base). */
export const SettingsV1 = defineTable("sessions.settings", {
	version: 1,
	columns: {
		agent: AgentThingId,
		conversation: CONVERSATION,
		session: SessionId,
		model: json(choice(ModelChoiceOrNull), { version: 1 }),
		location: json(choice(LocationOrNull), { version: 1 }),
		compaction: json(choice(CompactionOrNull), { version: 1 }),
		machine: NAMED_MACHINE,
		provider: NAMED_PROVIDER,
	},
	key: ["agent", "conversation"],
	indexes: {
		by_machine: ["machine", "session", "agent", "conversation"],
		by_provider: ["provider", "session", "agent", "conversation"],
	},
});

/**
 * One row per conversation with a choice of its own (decision 127: it goes when its conversation ends): its session,
 * its model, location and compaction, each never set or set (a set `null`: cleared, so it follows its owner or the run
 * settings again, and a clear reaches a worker at its first follow too), and the things a set model and location name
 * (`machine`, `provider`: `NO_MACHINE`, `NO_PROVIDER` for none; indexes `by_machine`, `by_provider`, as on `Agents`).
 * Version 2: the agent thing is `agentThing` (was `agent`).
 */
export const Settings = evolveTable(SettingsV1, (t) => t.rename("agent", "agentThing"));

/** A conversation's choices as stored (see `Settings`). */
export type SettingLine = RowOf<ColumnsOf<typeof Settings>>;

/** Version 1 of `Conversations` (its history base). */
export const ConversationsV1 = defineTable("sessions.conversations", {
	version: 1,
	columns: {
		agent: AgentThingId,
		conversation: CONVERSATION,
		name: str(),
		model: json(ModelChoiceOrNull, { version: 1 }),
		location: json(LocationOrNull, { version: 1 }),
		run: json(RunStateV1, { version: 1 }),
		lastActivity: EpochMs,
	},
	key: ["agent", "conversation"],
	indexes: { by_activity: ["agent", "lastActivity", "conversation"] },
});

/**
 * One row per conversation the worker reported (the main one included): its name, model, location, run and newest
 * entry's time, as the last report naming it said. Index `by_activity`: an agent thing's conversations newest first.
 * Version 2: the agent thing is `agentThing` (was `agent`), the newest entry's time `lastActivityAt` (was
 * `lastActivity`), a busy run's start `startedAt`.
 */
export const Conversations = evolveTable(ConversationsV1, (t) =>
	t.rename("agent", "agentThing").rename("lastActivity", "lastActivityAt").json("run", RUN_V2),
);

/** The thing a location names: its machine (`NO_MACHINE`: none), its row's `machine` column. */
export function machineOf(location: Static<typeof LocationOrNull>): MachineId {
	return location?.machine ?? NO_MACHINE;
}

/** The thing a model choice names: its provider (`NO_PROVIDER`: none), its row's `provider` column. */
export function providerOf(model: Static<typeof ModelChoiceOrNull>): ProviderId {
	return model?.provider ?? NO_PROVIDER;
}
