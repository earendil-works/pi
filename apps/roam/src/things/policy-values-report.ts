// What came of the config files' values and locks of seeded kinds (target §4 "Device policy: a seeded kind's values
// and locks"): per layer and `kinds` entry, each field's state (pushed, being applied, failed, left out, waiting) and
// the lock's (in force, being applied, held closed, released, not lockable), built by the things store from the
// installed compile, its locks and its pushers' last reports. Two readers: `pi.json`'s report (reporter
// `pi.things.policy-values`: one entry at each field's own pointer, value-free text, a value only as `shownValue` of
// the field's stored schema shows it) and owners' `PolicyValuesView` (the same, as data, for the Policy page). Pure.

import {
	arr,
	bool,
	int,
	type JsonValue,
	KindName,
	lit,
	type MessageData,
	MessageSchema,
	nul,
	obj,
	opt,
	type Schema,
	type Static,
	str,
	type TableItem,
	union,
	unknown,
} from "@earendil-works/pi-roam/v1";
import { type ConfigLayer, ConfigLayer as ConfigLayerSchema } from "../api/v1/shared/config-layer.ts";
import type { ConfigEntryReport } from "../config/config-file.ts";
import { pointerOf, shownValue } from "../config/display.ts";
import type { KindHook, RegisteredKind } from "./contract.server.ts";
import { pluginOfName } from "./contract.ts";
import type { ReasonMessages } from "./hooks.ts";
import { messages } from "./messages.ts";
import type { PolicyNow } from "./policy.ts";
import type { CompiledPolicy, LayerInput } from "./policy-compile.ts";
import type { LockRequest } from "./policy-locks.ts";

/** How a field the files set stands after its pusher's last step. */
export const FieldStateSchema = union([
	obj({ kind: lit("pushed") }),
	obj({ kind: lit("failed"), why: MessageSchema }),
	obj({ kind: lit("leftOut"), why: MessageSchema }),
	obj({ kind: lit("waiting"), on: KindName }),
]);

/** A pusher's last report of its kind (`Things.reportPush`): each field's state and value now, why its lock waits. */
export type PushReport = {
	readonly generation: number;
	readonly fields: Readonly<Record<string, { readonly state: FieldState; readonly effective?: JsonValue }>>;
	readonly why: MessageData;
};

/** How a field the files set stands (see the schema). */
export type FieldState = Static<typeof FieldStateSchema>;

/** A JSON value (a shown value, a field's stored one): any value; a JSON one on the wire. */
export const JsonValueSchema = unknown() as Schema<JsonValue>;

/**
 * A field's state as owners read it: a pusher's, or being applied, or waiting (for a plugin, or a seeded thing by its
 * name).
 */
const ValueState = union([
	obj({ kind: lit("pushed") }),
	obj({ kind: lit("due") }),
	obj({ kind: lit("failed"), why: MessageSchema }),
	obj({ kind: lit("leftOut"), why: MessageSchema }),
	obj({ kind: lit("waiting"), for: str() }),
]);

/** A lock's state as owners read it. */
const LockState = union([
	obj({ kind: lit("inForce"), fields: arr(str()) }),
	obj({ kind: lit("applying") }),
	obj({ kind: lit("heldClosed"), why: MessageSchema }),
	obj({ kind: lit("released"), why: MessageSchema }),
	obj({ kind: lit("leftOut"), why: MessageSchema }),
	obj({ kind: lit("waiting"), for: str() }),
]);

/**
 * The values and locks of the config files' `kinds` entries as owners read them: each layer's file, and per entry its
 * fields (a field the kind doesn't have unnamed) and its lock; a value only as `shownValue` shows the stored one.
 */
export const PolicyValues = obj({
	generation: int({ min: 0 }),
	files: arr(obj({ layer: ConfigLayerSchema, label: str(), sources: arr(str()) })),
	entries: arr(
		obj({
			layer: ConfigLayerSchema,
			key: str(),
			/** No kind of this name is registered: the plugin it waits for (its fields and lock wait with it). */
			waiting: opt(str()),
			// `known`: a field of the kind (a key it doesn't have is never shown as text).
			fields: arr(obj({ field: str(), known: bool(), state: ValueState, effective: opt(JsonValueSchema) })),
			lock: union([nul(), LockState]),
		}),
	),
});

/** The values and locks as owners read them (see the schema). */
export type PolicyValues = Static<typeof PolicyValues>;

/** What the report is built from: the layers taken, the installed snapshot, the registries, the locks, the pushers. */
export type ValuesInputs = {
	readonly layers: readonly { readonly input: LayerInput; readonly sources: readonly string[] }[];
	readonly now: PolicyNow;
	readonly kinds: ReadonlyMap<KindName, TableItem<RegisteredKind>>;
	/** The workspace kinds registered now: their entries take no values. */
	readonly workspaceKinds: ReadonlyMap<KindName, unknown>;
	readonly hooks: ReadonlyMap<KindName, TableItem<KindHook>>;
	readonly requests: ReadonlyMap<KindName, LockRequest>;
	readonly pushes: ReadonlyMap<KindName, PushReport>;
};

/** The values report of `inputs` (see the file's head), as owners read it. */
export function policyValuesOf(inputs: ValuesInputs): PolicyValues {
	const { compiled } = inputs.now;
	const interfaces = new Set([...inputs.kinds.values()].map(({ value }) => value.policy.implements));
	const entries: PolicyValues["entries"][number][] = [];
	for (const { input } of inputs.layers) {
		for (const [key, entry] of Object.entries(input.kinds)) {
			if (entry.value === undefined && entry.lock !== true) continue;
			const fields = Object.keys(entry.value ?? {});
			const registered = inputs.kinds.get(key as KindName)?.value;
			if (registered === undefined) {
				// An interface's key or a workspace kind takes no values; another name waits for its plugin.
				const waiting =
					interfaces.has(key as KindName) || inputs.workspaceKinds.has(key as KindName)
						? undefined
						: pluginOfName(key as KindName);
				const state =
					waiting === undefined
						? { kind: "leftOut" as const, why: messages.message("policyValueNotSeeded") }
						: { kind: "waiting" as const, for: waiting };
				entries.push({
					layer: input.layer,
					key,
					...(waiting === undefined ? {} : { waiting }),
					fields: fields.map((field) => ({ field, known: false, state })),
					lock: entry.lock === true ? state : null,
				});
				continue;
			}
			entries.push({
				layer: input.layer,
				key,
				fields: fields.map((field) => fieldOf(inputs, compiled, registered, input.layer, field)),
				lock: entry.lock === true ? lockOf(inputs, compiled, registered, input.layer) : null,
			});
		}
	}
	return {
		generation: compiled.generation,
		files: inputs.layers.map(({ input, sources }) => ({
			layer: input.layer,
			label: input.label,
			sources: [...sources],
		})),
		entries,
	};
}

/** Field `field` of layer `layer`'s entry for kind `registered` (see `PolicyValues`). */
function fieldOf(
	inputs: ValuesInputs,
	compiled: CompiledPolicy,
	registered: RegisteredKind,
	layer: ConfigLayer,
	field: string,
): PolicyValues["entries"][number]["fields"][number] {
	const facts = registered.policy;
	if (facts.values === undefined)
		return { field, known: false, state: { kind: "leftOut", why: messages.message("policyValueNotSeeded") } };
	const known = Object.hasOwn(facts.values, field);
	const policy = compiled.of(facts);
	const at = pointerOf(["kinds", registered.name, "value", field]);
	const problem = policy?.problems.find((one) => one.layer === layer && one.at === at);
	if (problem !== undefined) return { field, known, state: { kind: "leftOut", why: problem.why } };
	const set = policy?.values.get(field);
	if (set !== undefined && set.by !== layer)
		return { field, known, state: { kind: "leftOut", why: messages.message("policyFieldOverridden", set.by) } };
	const push = inputs.pushes.get(registered.name);
	const reported = push?.generation === compiled.generation ? push.fields[field] : undefined;
	const fields = inputs.hooks.get(registered.name)?.value.policy?.value?.fields;
	const stored = fields !== undefined && Object.hasOwn(fields, field) ? fields[field] : undefined;
	const effective =
		reported?.effective === undefined || stored === undefined ? undefined : shownValue(reported.effective, stored);
	const shown = effective === undefined ? {} : { effective };
	if (reported === undefined) return { field, known, state: DUE, ...shown };
	const { state } = reported;
	if (state.kind === "waiting") {
		// Named as the seed is ("This device"), the kind's name while that kind isn't registered.
		const seed = inputs.kinds.get(state.on)?.value.seed?.name ?? state.on;
		return { field, known, state: { kind: "waiting", for: seed }, ...shown };
	}
	return { field, known, state, ...shown };
}

/** Being applied: no step of this generation reported the field yet. */
const DUE = { kind: "due" } as const;

/** The lock layer `layer`'s entry requests on kind `registered`, as it stands (see `PolicyValues`). */
function lockOf(
	inputs: ValuesInputs,
	compiled: CompiledPolicy,
	registered: RegisteredKind,
	layer: ConfigLayer,
): NonNullable<PolicyValues["entries"][number]["lock"]> {
	const at = pointerOf(["kinds", registered.name, "lock"]);
	const policy = compiled.of(registered.policy);
	const problem = policy?.problems.find((one) => one.layer === layer && one.at === at);
	if (problem !== undefined) return { kind: "leftOut", why: problem.why };
	const { gates, locked } = inputs.now;
	const name = registered.name;
	const held = locked.get(name);
	if (held !== undefined) return { kind: "inForce", fields: [...held.fields.keys()] };
	const gate = gates.get(name);
	if (gate?.kind === "applying") return { kind: "applying" };
	if (gate?.kind === "heldClosed") return { kind: "heldClosed", why: gate.why };
	if (inputs.requests.has(name))
		return { kind: "released", why: inputs.pushes.get(name)?.why ?? messages.message("policyLockFailed") };
	return { kind: "waiting", for: pluginOfName(name) };
}

/**
 * `values` as `pi.json`'s report's entries (see the file's head), a kind plugin's reasons in English by the messages
 * its value hook hands over (`hooks`).
 */
export function valuesEntries(
	values: PolicyValues,
	hooks: ReadonlyMap<KindName, TableItem<KindHook>>,
): ConfigEntryReport[] {
	const english = englishIn(hooks);
	const entries: ConfigEntryReport[] = [];
	for (const { layer, key, waiting, fields, lock } of values.entries) {
		// A kind no plugin registers: one entry at its key, its fields and lock waiting with it.
		if (waiting !== undefined) {
			entries.push({ at: pointerOf(["kinds", key]), layer, status: "waiting", text: `waiting for ${waiting}` });
			continue;
		}
		for (const row of fields) {
			entries.push({
				at: pointerOf(["kinds", key, "value", row.field]),
				layer,
				rule: "strongest",
				// A key the kind doesn't have is never echoed in the text (the pointer is the file's own).
				...fieldOutcome(row.known ? row.field : "this field", row.state, english),
				...(row.effective === undefined ? {} : { effective: row.effective as ConfigEntryReport["effective"] }),
			});
		}
		if (lock !== null)
			entries.push({
				at: pointerOf(["kinds", key, "lock"]),
				layer,
				rule: "strongest",
				...lockOutcome(lock, english),
			});
	}
	return entries;
}

/** A field's status and text, the field named `name` (value-free). */
function fieldOutcome(
	name: string,
	state: PolicyValues["entries"][number]["fields"][number]["state"],
	english: (why: MessageData) => string,
): Pick<ConfigEntryReport, "status" | "text"> {
	switch (state.kind) {
		case "pushed":
			return { status: "applied", text: `${name}: pushed` };
		case "due":
			return { status: "waiting", text: `${name}: being applied` };
		case "waiting":
			return { status: "waiting", text: `${name}: waiting for ${state.for}` };
		case "failed":
			return { status: "not-applied", text: `${name}: couldn't be applied (${english(state.why)})` };
		case "leftOut":
			return { status: "not-applied", text: `${name}: ${english(state.why)}` };
	}
}

/** A lock's status and text. */
function lockOutcome(
	lock: NonNullable<PolicyValues["entries"][number]["lock"]>,
	english: (why: MessageData) => string,
): Pick<ConfigEntryReport, "status" | "text"> {
	switch (lock.kind) {
		case "inForce":
			return { status: "applied", text: `locked: ${lock.fields.join(", ")}` };
		case "applying":
			return { status: "waiting", text: "being applied" };
		case "waiting":
			return { status: "waiting", text: `waiting for ${lock.for}` };
		case "heldClosed":
			return { status: "not-applied", text: `device policy can't be applied: ${english(lock.why)}` };
		case "released":
			return { status: "not-applied", text: `not in force: ${english(lock.why)}` };
		case "leftOut":
			return { status: "not-applied", text: english(lock.why) };
	}
}

/**
 * A message in English for the report: the things layer's own, or a kind plugin's by the messages its value hook hands
 * over (`policy.value.messages`), each from its first catalog; any other by its key alone.
 */
function englishIn(hooks: ReadonlyMap<KindName, TableItem<KindHook>>): (why: MessageData) => string {
	const byNamespace = new Map<string, ReasonMessages>([[messages.namespace, messages]]);
	for (const { value } of hooks.values()) {
		const own = value.policy?.value?.messages;
		if (own !== undefined) byNamespace.set(own.namespace, own);
	}
	return (why) => byNamespace.get(why.namespace)?.in(undefined).render(why) ?? why.key;
}
