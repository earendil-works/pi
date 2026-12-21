// The entries of a `keybindings.json` layer (target §21, "Commands and keys"): its value as the config reader parsed
// and gave it (`$schema` dropped there, comments and trailing commas taken), an object of entries by command id, each a
// change as the person's preference holds them (`add`, `remove`). Each entry is checked on its own: one that isn't a
// change, or holds a key that doesn't parse, is skipped with why (in fixed words: which list and place, never the key's
// text), the others kept. Command ids aren't checked: commands are declared on the page only, so a mistyped id is the
// editor's to show ("No plugin declares this command").

import { checkValue, parseKey } from "@earendil-works/pi-roam/v1";
import { type StoredChange, StoredChangeSchema, type StoredChanges } from "./own.ts";

/** A layer's entries read: its changes, and the entries skipped (why, by command id). */
export type Entries = { readonly changes: StoredChanges; readonly skipped: Readonly<Record<string, string>> };

/** Reads the entries of a layer's value (see the file's head). */
export function entriesOf(value: Readonly<Record<string, unknown>>): Entries {
	const changes: Record<string, StoredChange> = {};
	const skipped: Record<string, string> = {};
	for (const [command, entry] of Object.entries(value)) {
		// Fixed words, never the schema's or the key parser's text: they quote what the file holds.
		const refusal =
			checkValue(StoredChangeSchema, entry) === undefined ? badKey(entry as StoredChange) : NOT_A_CHANGE;
		// Checked just above: the entry is a change.
		if (refusal === undefined) changes[command] = entry as StoredChange;
		else skipped[command] = refusal;
	}
	return { changes, skipped };
}

/** Why an entry that isn't a change is skipped. */
const NOT_A_CHANGE = "not a change of keys: an object with lists add and remove";

/** Which key of `change` doesn't parse, by its list and place (1-based); none when each does. */
function badKey(change: StoredChange): string | undefined {
	const add = (change.add ?? []).findIndex(
		(key) => parseKey(typeof key === "string" ? key : key.key).kind === "invalid",
	);
	if (add !== -1) return `add, key ${add + 1}: not a key`;
	const remove = (change.remove ?? []).findIndex((key) => parseKey(key).kind === "invalid");
	return remove === -1 ? undefined : `remove, key ${remove + 1}: not a key`;
}
