// A seeded kind's values and lock from the config layers' `kinds` entries (target §4 "Policy"): the values part of a
// policy compile (`compilePolicy` merges it beside the restrictions). Per field the strongest layer that sets it gives
// its value, checked against the kind's file schema for it; a field that fails is left out with its reason and no
// weaker layer steps in. A lock is requested when any layer locks a kind that takes one, by the strongest locking
// layer; it names every value field for a kind whose lock withholds ticks (a whole-switch lock: ticks can't be
// withheld per field), else the fields the files set (all of them for a lock with no value). Pure.

import { checkValue, type JsonValue } from "@earendil-works/pi-roam/v1";
import { CONFIG_LAYERS, type ConfigLayer } from "../api/v1/shared/config-layer.ts";
import { pointerOf } from "../config/display.ts";
import type { KindFacts } from "./kind-facts.ts";
import { messages } from "./messages.ts";
import type { KindPolicy, LayerInput, PolicyProblem } from "./policy-compile.ts";

/** One layer's value and lock for one `kinds` key (a kind's or an interface's name). */
export type ValueEntry = {
	readonly layer: ConfigLayer;
	readonly key: string;
	readonly value: Readonly<Record<string, JsonValue>> | undefined;
	readonly lock: boolean;
};

/** A kind's merged values and lock, and what was left out (`KindPolicy`'s values members). */
export type KindValues = Pick<KindPolicy, "values" | "lock" | "problems">;

/** The value and lock entries of `layers` by `kinds` key, strongest layer first (keys with neither left out). */
export function valueEntriesOf(layers: readonly LayerInput[]): ReadonlyMap<string, readonly ValueEntry[]> {
	const entries = new Map<string, ValueEntry[]>();
	for (const input of [...layers].sort((a, b) => CONFIG_LAYERS.indexOf(a.layer) - CONFIG_LAYERS.indexOf(b.layer))) {
		for (const [key, entry] of Object.entries(input.kinds)) {
			if (entry.value === undefined && entry.lock !== true) continue;
			const one: ValueEntry = { layer: input.layer, key, value: entry.value, lock: entry.lock === true };
			const list = entries.get(key);
			if (list === undefined) entries.set(key, [one]);
			else list.push(one);
		}
	}
	return entries;
}

/**
 * Kind `facts`' values and lock from its own entries `own` and its interface's `shared` (each strongest first), see
 * the file's head; `undefined` when no entry names it. Only a seeded kind with values takes them: on any other kind,
 * and under an interface's key, they are problems, never applied.
 */
export function kindValuesOf(
	facts: KindFacts,
	own: readonly ValueEntry[],
	shared: readonly ValueEntry[],
): KindValues | undefined {
	if (own.length === 0 && shared.length === 0) return undefined;
	const problems: PolicyProblem[] = [];
	for (const entry of shared) problems.push(...notSeeded(entry));
	const fields = facts.values;
	if (fields === undefined) {
		for (const entry of own) problems.push(...notSeeded(entry));
		return { values: NO_VALUES, lock: undefined, problems };
	}
	const values = new Map<string, { readonly value: JsonValue; readonly by: ConfigLayer }>();
	// The fields some layer sets, valid or not: what a lock withholding nothing names.
	const set = new Set<string>();
	for (const entry of own) {
		for (const [field, value] of Object.entries(entry.value ?? {})) {
			const at = pointerOf(["kinds", entry.key, "value", field]);
			// Only the kind's own fields: a file's key such as `toString` is no field of it.
			const schema = Object.hasOwn(fields, field) ? fields[field] : undefined;
			if (schema === undefined) {
				problems.push({ layer: entry.layer, at, why: messages.message("policyNoSuchField") });
				continue;
			}
			// A stronger layer set it already: its value (or its problem) stands.
			if (set.has(field)) continue;
			set.add(field);
			if (checkValue(schema, value) === undefined) values.set(field, { value, by: entry.layer });
			else problems.push({ layer: entry.layer, at, why: messages.message("policyFieldInvalid") });
		}
	}
	return { values: values.size === 0 ? NO_VALUES : values, lock: lockOf(facts, own, set, problems), problems };
}

/** No values. */
const NO_VALUES: KindPolicy["values"] = new Map();

/**
 * The lock the strongest locking entry of `own` requests on kind `facts` (`set`: the fields some layer sets); a kind
 * that takes no lock gets a problem in `problems` instead.
 */
function lockOf(
	facts: KindFacts,
	own: readonly ValueEntry[],
	set: ReadonlySet<string>,
	problems: PolicyProblem[],
): KindPolicy["lock"] {
	const locking = own.find((entry) => entry.lock);
	if (locking === undefined) return undefined;
	if (facts.withholds === undefined) {
		problems.push({
			layer: locking.layer,
			at: pointerOf(["kinds", locking.key, "lock"]),
			why: messages.message("policyNoLock"),
		});
		return undefined;
	}
	const all = Object.keys(facts.values ?? {});
	const named = facts.withholds.length > 0 || set.size === 0 ? all : all.filter((field) => set.has(field));
	return { by: locking.layer, fields: named };
}

/** The problems of `entry` on a kind that takes no values (or under an interface's key): its value and its lock. */
function notSeeded(entry: ValueEntry): PolicyProblem[] {
	const why = messages.message("policyValueNotSeeded");
	return [
		...(entry.value === undefined ? [] : [{ layer: entry.layer, at: pointerOf(["kinds", entry.key, "value"]), why }]),
		...(entry.lock ? [{ layer: entry.layer, at: pointerOf(["kinds", entry.key, "lock"]), why }] : []),
	];
}
