// The entries of a `keybindings.json` layer (target §21, "Commands and keys"): its value as the config reader parsed
// and gave it (`$schema` dropped there, comments and trailing commas taken), an object of entries by command id, each a
// change as the person's preference holds them (`add`, `remove`). Each entry is checked on its own: one that isn't a
// change, or holds a key that doesn't parse, is skipped with why, the others kept. Command ids aren't checked: commands
// are declared on the page only, so a mistyped id is the editor's to show ("No plugin declares this command").

import { checkValue, parseKey } from "@earendil-works/p4/v1";
import { type StoredChange, StoredChangeSchema, type StoredChanges } from "./own.ts";

/** A layer's entries read: its changes, and the entries skipped (why, by command id). */
export type Entries = { readonly changes: StoredChanges; readonly skipped: Readonly<Record<string, string>> };

/** Reads the entries of a layer's value (see the file's head). */
export function entriesOf(value: Readonly<Record<string, unknown>>): Entries {
	const changes: Record<string, StoredChange> = {};
	const skipped: Record<string, string> = {};
	for (const [command, entry] of Object.entries(value)) {
		const refusal = checkValue(StoredChangeSchema, entry) ?? badKey(entry as StoredChange);
		// Checked just above: the entry is a change.
		if (refusal === undefined) changes[command] = entry as StoredChange;
		else skipped[command] = refusal;
	}
	return { changes, skipped };
}

/** Why a key of `change` doesn't parse; none when each does. */
function badKey(change: StoredChange): string | undefined {
	for (const key of change.add ?? []) {
		const parsed = parseKey(typeof key === "string" ? key : key.key);
		if (parsed.kind === "invalid") return parsed.reason;
	}
	for (const key of change.remove ?? []) {
		const parsed = parseKey(key);
		if (parsed.kind === "invalid") return parsed.reason;
	}
	return undefined;
}
