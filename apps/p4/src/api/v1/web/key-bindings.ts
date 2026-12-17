// Which keys run which command on this device (target §21, "Commands and keys"): each command's keys are its defaults
// for this kind of device (a default marked for a Mac or for every other device counts only there), then the device
// policy's change, then the Pi's, then the person's (each layer: less its `remove`, plus its `add`),
// and the index the dispatcher reads a press through, `key → bound keys` by the first step. Order in each list: the
// person's added keys first, then the Pi's, then the device policy's, then the defaults, each in plugin order. Built
// once per change of the declarations or the rules (and per kind of device), kept while the declarations' value lives;
// a command's list stays the same array across a rebuild that didn't change it, so a hook answering from it keeps its
// identity. A change naming a command no plugin declares is kept and ignored; one holding a key that doesn't parse is
// skipped whole and listed in `problems`. Browser only, pure.

import { type KeySteps, parseKey } from "../shared/key-names.ts";
import type { AddedKey, DeclaredCommands, KeyBinding, KeyChange, KeyRulesValue } from "./commands.ts";
import { stepIndexKey } from "./key-events.ts";

/** One key in effect for a command: its steps, its text written back, its args, and the layer it comes from. */
export type BoundKey = {
	readonly command: string;
	readonly text: string;
	readonly steps: KeySteps;
	/** The args a press hands the handler; `undefined`: none. */
	readonly args: unknown;
	readonly layer: KeyLayer;
};

/** Where a key comes from: the person's preference, the Pi's file, the device policy's file, the plugin's declaration. */
export type KeyLayer = "person" | "pi" | "admin" | "default";

/** A bound key in the index, with its place in the whole order (person's, Pi's, device policy's, defaults). */
export type IndexedKey = { readonly bound: BoundKey; readonly order: number };

/** A change skipped because a key of it doesn't parse. */
export type KeyProblem = { readonly command: string; readonly layer: ChangeLayer; readonly reason: string };

/** A layer that changes the defaults. */
export type ChangeLayer = Exclude<KeyLayer, "default">;

/** The keys in effect on one kind of device. */
export type Bindings = {
	readonly apple: boolean;
	/** Each declared command's keys in effect, in order (see the file's head); a command with none is missing. */
	readonly byCommand: ReadonlyMap<string, readonly BoundKey[]>;
	/** Every key in effect by its first step's index key on this device (`stepIndexKey`), in order. */
	readonly byFirstStep: ReadonlyMap<string, readonly IndexedKey[]>;
	readonly problems: readonly KeyProblem[];
};

/** No command declared yet, on a Mac and elsewhere. */
const NONE_APPLE: Bindings = { apple: true, byCommand: new Map(), byFirstStep: new Map(), problems: [] };
const NONE_OTHER: Bindings = { ...NONE_APPLE, apple: false };

/** The bindings built per declarations' value (`Built`): gone with the value, and each with its rules value. */
const built = new WeakMap<DeclaredCommands, Built>();

/**
 * The bindings built for one declarations' value: per rules value (a slot for none), each by both inputs, so two
 * readers of different rules (the dispatcher's, the keys editor's own) never rebuild each other's; and the last built,
 * whose unchanged lists a rebuild keeps.
 */
type Built = {
	none: Bindings | undefined;
	readonly byRules: WeakMap<KeyRulesValue, Bindings>;
	last: Bindings | undefined;
};

/** The bindings of `commands` changed by `rules` on this device (`apple`); built once per change (see the file's head). */
export function bindingsOf(
	commands: DeclaredCommands | undefined,
	rules: KeyRulesValue | undefined,
	apple: boolean,
): Bindings {
	if (commands === undefined) return apple ? NONE_APPLE : NONE_OTHER;
	let entry = built.get(commands);
	if (entry === undefined) {
		entry = { none: undefined, byRules: new WeakMap(), last: undefined };
		built.set(commands, entry);
	}
	const kept = rules === undefined ? entry.none : entry.byRules.get(rules);
	if (kept !== undefined && kept.apple === apple) return kept;
	const bindings = build(commands, rules, apple, entry.last);
	if (rules === undefined) entry.none = bindings;
	else entry.byRules.set(rules, bindings);
	entry.last = bindings;
	return bindings;
}

/** The layers in the index's order. */
const LAYERS: readonly KeyLayer[] = ["person", "pi", "admin", "default"];

/** Builds the bindings, keeping each command's list of `previous` that came out the same. */
function build(
	commands: DeclaredCommands,
	rules: KeyRulesValue | undefined,
	apple: boolean,
	previous: Bindings | undefined,
): Bindings {
	const problems: KeyProblem[] = [];
	const byCommand = new Map<string, readonly BoundKey[]>();
	for (const [id, { value }] of commands) {
		const defaults = defaultKeys(id, value.keys ?? [], apple);
		const afterAdmin = changed(id, defaults, rules?.admin.get(id), "admin", problems);
		const afterPi = changed(id, afterAdmin, rules?.pi.get(id), "pi", problems);
		const keys = changed(id, afterPi, rules?.person.get(id), "person", problems);
		if (keys.length === 0) continue;
		const before = previous?.byCommand.get(id);
		byCommand.set(id, before !== undefined && sameKeys(before, keys) ? before : keys);
	}
	const byFirstStep = new Map<string, IndexedKey[]>();
	let order = 0;
	for (const layer of LAYERS) {
		for (const keys of byCommand.values()) {
			for (const bound of keys) {
				if (bound.layer !== layer) continue;
				const at = stepIndexKey(bound.steps[0], apple);
				const list = byFirstStep.get(at);
				const indexed = { bound, order: order++ };
				if (list === undefined) byFirstStep.set(at, [indexed]);
				else list.push(indexed);
			}
		}
	}
	return { apple, byCommand, byFirstStep, problems };
}

/**
 * A command's default keys for this kind of device (`apple`): one marked for the other kind is left out, and so is one
 * that doesn't parse (reported at compose).
 */
function defaultKeys(command: string, bindings: readonly KeyBinding[], apple: boolean): BoundKey[] {
	const keys: BoundKey[] = [];
	for (const binding of bindings) {
		if (typeof binding !== "string" && binding.platform !== undefined && (binding.platform === "mac") !== apple)
			continue;
		const bound = boundKey(command, binding, "default");
		if (bound.kind === "key") keys.push(bound.key);
	}
	return keys;
}

function boundKey(
	command: string,
	binding: AddedKey,
	layer: KeyLayer,
): { readonly kind: "key"; readonly key: BoundKey } | { readonly kind: "invalid"; readonly reason: string } {
	const written = typeof binding === "string" ? { key: binding } : binding;
	const parsed = parseKey(written.key);
	if (parsed.kind === "invalid") return parsed;
	return { kind: "key", key: { command, text: parsed.text, steps: parsed.steps, args: written.args, layer } };
}

/**
 * `keys` changed by `change` (its layer's): less `remove` (by text), its `add` before them (a key there already kept as
 * it is). A change holding a key that doesn't parse is skipped whole, listed in `problems`.
 */
function changed(
	command: string,
	keys: readonly BoundKey[],
	change: KeyChange | undefined,
	layer: ChangeLayer,
	problems: KeyProblem[],
): readonly BoundKey[] {
	if (change === undefined) return keys;
	const removed = new Set<string>();
	for (const text of change.remove ?? []) {
		const parsed = parseKey(text);
		if (parsed.kind === "invalid") {
			problems.push({ command, layer, reason: parsed.reason });
			return keys;
		}
		removed.add(parsed.text);
	}
	const added: BoundKey[] = [];
	for (const binding of change.add ?? []) {
		const bound = boundKey(command, binding, layer);
		if (bound.kind === "invalid") {
			problems.push({ command, layer, reason: bound.reason });
			return keys;
		}
		added.push(bound.key);
	}
	const kept = keys.filter((key) => !removed.has(key.text));
	const fresh = added.filter((key) => !kept.some((other) => other.text === key.text));
	return [...fresh, ...kept];
}

/** Whether two lists of a command's keys say the same, key by key. */
function sameKeys(before: readonly BoundKey[], now: readonly BoundKey[]): boolean {
	if (before.length !== now.length) return false;
	return before.every((key, at) => {
		const other = now[at];
		return (
			other !== undefined && key.text === other.text && key.layer === other.layer && Object.is(key.args, other.args)
		);
	});
}
