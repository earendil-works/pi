// The person's key entries as the keys editor changes them (target §21, "Commands and keys"; the preference
// `pi.commands.keys`): one entry per command id, `add` (keys added) and `remove` (keys of the plugin's defaults or of
// the Pi's file taken away, by their text). Each change answers the next whole value from the value as it is at the
// write (the preference is one person's own, written whole): + adds to `add` (or takes the key out of `remove` where
// the person had removed it), or with args (`withKeyArgs`) adds one of theirs carrying them; × on one of theirs takes
// it out of `add`, × on a default or one from this Pi puts it in `remove`; Restore takes a key out of `remove`; Reset
// deletes the entry. An entry left with nothing is deleted. A key is compared by its text written back (`parseKey`), so
// `shift+mod+t` and `mod+shift+t` are one key. Also the check of a whole value typed or imported (Edit as JSON, Import)
// and what replacing one value with another changes, per command.

import { type JsonValue, parseKey } from "@earendil-works/pi-roam/v1";
import type { StoredChange, StoredChanges, StoredKey } from "./own.ts";

/** The person's entries, by command id (the preference's value). */
export type KeyEntries = StoredChanges;

/** `entries` with `key` (as written back) added for `command`. */
export function withKey(entries: KeyEntries, command: string, key: string): KeyEntries {
	const entry = entries[command] ?? {};
	const removed = entry.remove ?? [];
	// A key the person removed earlier comes back by leaving `remove`: the layer below has it already.
	if (removed.some((text) => sameText(text, key)))
		return withEntry(entries, command, { ...entry, remove: removed.filter((text) => !sameText(text, key)) });
	const added = entry.add ?? [];
	if (added.some((binding) => sameText(textOf(binding), key))) return entries;
	return withEntry(entries, command, { ...entry, add: [...added, key] });
}

/**
 * `entries` with `key` (as written back) added for `command` with `args`: the person's own key, replacing one of theirs
 * with the same text; a key of the layers below with that text stays removed where they removed it.
 */
export function withKeyArgs(entries: KeyEntries, command: string, key: string, args: JsonValue): KeyEntries {
	const entry = entries[command] ?? {};
	const added = (entry.add ?? []).filter((binding) => !sameText(textOf(binding), key));
	return withEntry(entries, command, { ...entry, add: [...added, { key, args }] });
}

/** `entries` without the person's own `key` for `command` (out of `add`). */
export function withoutOwnKey(entries: KeyEntries, command: string, key: string): KeyEntries {
	const entry = entries[command];
	if (entry === undefined) return entries;
	return withEntry(entries, command, {
		...entry,
		add: (entry.add ?? []).filter((binding) => !sameText(textOf(binding), key)),
	});
}

/** `entries` with a key of the layers below (a default, one from this Pi) removed for `command` (into `remove`). */
export function withKeyRemoved(entries: KeyEntries, command: string, key: string): KeyEntries {
	const entry = entries[command] ?? {};
	const removed = entry.remove ?? [];
	if (removed.some((text) => sameText(text, key))) return entries;
	return withEntry(entries, command, { ...entry, remove: [...removed, key] });
}

/** `entries` with `key` out of `command`'s `remove`: the layers below have it again. */
export function withKeyRestored(entries: KeyEntries, command: string, key: string): KeyEntries {
	const entry = entries[command];
	if (entry === undefined) return entries;
	return withEntry(entries, command, {
		...entry,
		remove: (entry.remove ?? []).filter((text) => !sameText(text, key)),
	});
}

/** `entries` without `command`'s entry: its keys are the defaults, with the Pi's changes. */
export function withoutEntry(entries: KeyEntries, command: string): KeyEntries {
	if (!Object.hasOwn(entries, command)) return entries;
	const { [command]: _gone, ...rest } = entries;
	return rest;
}

/** A key's text as written in a binding. */
function textOf(binding: StoredKey): string {
	return typeof binding === "string" ? binding : binding.key;
}

/** Whether two keys as written are one key: by their text written back, else as written. */
function sameText(a: string, b: string): boolean {
	return written(a) === written(b);
}

function written(text: string): string {
	const parsed = parseKey(text);
	return parsed.kind === "key" ? parsed.text : text;
}

/** `entries` with `command`'s entry `entry`: its empty lists left out, and the entry deleted when nothing is left. */
function withEntry(entries: KeyEntries, command: string, entry: StoredChange): KeyEntries {
	const add = entry.add ?? [];
	const remove = entry.remove ?? [];
	if (add.length === 0 && remove.length === 0) return withoutEntry(entries, command);
	const next: StoredChange = add.length === 0 ? { remove } : remove.length === 0 ? { add } : { add, remove };
	return { ...entries, [command]: next };
}

/** A whole value read from text (Edit as JSON, Import): the entries, or why they aren't. */
export type ReadEntries =
	| { readonly kind: "entries"; readonly entries: KeyEntries }
	| { readonly kind: "invalid"; readonly reason: string };

/**
 * Reads `text` as the person's entries: JSON, an object of entries (a `$schema` key is let through and dropped), each
 * `{ add?, remove? }` with `add` holding keys or `{ key, args? }` and `remove` keys, every key one that
 * parses. Typed or a file's: a trust boundary, so every part is checked.
 */
export function readEntries(text: string): ReadEntries {
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch (error) {
		return { kind: "invalid", reason: error instanceof Error ? error.message : String(error) };
	}
	if (!isObject(parsed)) return { kind: "invalid", reason: "not an object of commands" };
	const entries: Record<string, StoredChange> = {};
	for (const [command, value] of Object.entries(parsed)) {
		if (command === "$schema") continue;
		const entry = readEntry(command, value);
		if (entry.kind === "invalid") return entry;
		entries[command] = entry.entry;
	}
	return { kind: "entries", entries };
}

function readEntry(
	command: string,
	value: unknown,
): { readonly kind: "entry"; readonly entry: StoredChange } | Extract<ReadEntries, { kind: "invalid" }> {
	if (!isObject(value)) return { kind: "invalid", reason: `${command}: not { add, remove }` };
	for (const field of Object.keys(value))
		if (field !== "add" && field !== "remove") return { kind: "invalid", reason: `${command}: unknown "${field}"` };
	const add: StoredKey[] = [];
	if (value.add !== undefined) {
		if (!Array.isArray(value.add)) return { kind: "invalid", reason: `${command}: "add" is not a list` };
		for (const binding of value.add) {
			const read = readBinding(command, binding);
			if (read.kind === "invalid") return read;
			add.push(read.binding);
		}
	}
	const remove: string[] = [];
	if (value.remove !== undefined) {
		if (!Array.isArray(value.remove)) return { kind: "invalid", reason: `${command}: "remove" is not a list` };
		for (const key of value.remove) {
			if (typeof key !== "string")
				return { kind: "invalid", reason: `${command}: "remove" holds a key that isn't text` };
			const parsed = parseKey(key);
			if (parsed.kind === "invalid") return { kind: "invalid", reason: `${command}: ${parsed.reason}` };
			remove.push(key);
		}
	}
	const entry: StoredChange = add.length === 0 ? { remove } : remove.length === 0 ? { add } : { add, remove };
	return { kind: "entry", entry };
}

function readBinding(
	command: string,
	binding: unknown,
): { readonly kind: "binding"; readonly binding: StoredKey } | Extract<ReadEntries, { kind: "invalid" }> {
	const key = typeof binding === "string" ? binding : isObject(binding) ? binding.key : undefined;
	if (typeof key !== "string")
		return { kind: "invalid", reason: `${command}: "add" holds something that isn't a key` };
	const parsed = parseKey(key);
	if (parsed.kind === "invalid") return { kind: "invalid", reason: `${command}: ${parsed.reason}` };
	if (typeof binding === "string") return { kind: "binding", binding };
	if (!isObject(binding)) return { kind: "invalid", reason: `${command}: "add" holds something that isn't a key` };
	for (const field of Object.keys(binding))
		if (field !== "key" && field !== "args")
			return { kind: "invalid", reason: `${command}: a key's unknown "${field}"` };
	const args = binding.args as JsonValue | undefined;
	return { kind: "binding", binding: args === undefined ? { key } : { key, args } };
}

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** What replacing the person's entries changes for one command: its entry before and after (none: no entry). */
export type EntryChange = {
	readonly command: string;
	readonly before: StoredChange | undefined;
	readonly after: StoredChange | undefined;
};

/** The commands whose entry differs between `before` and `after`, by id: what an import changes. */
export function changesBetween(before: KeyEntries, after: KeyEntries): readonly EntryChange[] {
	const commands = new Set([...Object.keys(before), ...Object.keys(after)]);
	const changes: EntryChange[] = [];
	for (const command of [...commands].sort()) {
		const was = before[command];
		const now = after[command];
		if (!sameEntry(was, now)) changes.push({ command, before: was, after: now });
	}
	return changes;
}

/** Whether two entries hold the same keys, field by field: every key's text and its args (structurally). */
function sameEntry(a: StoredChange | undefined, b: StoredChange | undefined): boolean {
	if (a === undefined || b === undefined) return a === b;
	const added = a.add ?? [];
	const others = b.add ?? [];
	if (added.length !== others.length || !sameTexts(a.remove ?? [], b.remove ?? [])) return false;
	return added.every((binding, at) => {
		const other = others[at];
		return other !== undefined && sameBinding(binding, other);
	});
}

function sameBinding(a: StoredKey, b: StoredKey): boolean {
	const x = typeof a === "string" ? { key: a } : a;
	const y = typeof b === "string" ? { key: b } : b;
	return sameText(x.key, y.key) && sameJson(x.args, y.args);
}

/** Whether two JSON values (or none) are the same, structurally: arrays item by item, objects key by key. */
export function sameJson(a: JsonValue | undefined, b: JsonValue | undefined): boolean {
	if (a === b) return true;
	if (a === undefined || b === undefined || a === null || b === null) return false;
	if (typeof a !== "object" || typeof b !== "object") return false;
	if (Array.isArray(a) || Array.isArray(b)) {
		if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
		return a.every((item, at) => sameJson(item, b[at]));
	}
	const keys = Object.keys(a);
	if (keys.length !== Object.keys(b).length) return false;
	return keys.every((key) => Object.hasOwn(b, key) && sameJson(a[key], b[key]));
}

function sameTexts(a: readonly string[], b: readonly string[]): boolean {
	return a.length === b.length && a.every((text, at) => sameText(text, b[at] ?? ""));
}
