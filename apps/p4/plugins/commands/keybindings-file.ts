// The Pi's `keybindings.json` read (target §21, "Commands and keys"): an object of entries by command id, each a change
// as the person's preference holds them (`add`, `remove`), and an optional `$schema`. The text is a trust boundary (an
// owner, an agent or a tool wrote it): a text that isn't JSON, or isn't an object, is broken whole; an entry that isn't
// a change, or holds a key that doesn't parse, is skipped with why, the others kept. Command ids aren't checked:
// commands are declared on the page only, so a mistyped id is the editor's to show ("No plugin declares this command").

import { checkValue, parseKey } from "@earendil-works/p4/v1";
import { type StoredChange, StoredChangeSchema, type StoredChanges } from "./own.ts";

/** A file's text read: its changes and the entries skipped (why, by command id), or why it is broken. */
export type FileRead =
	| { readonly kind: "read"; readonly changes: StoredChanges; readonly skipped: Readonly<Record<string, string>> }
	| { readonly kind: "broken"; readonly error: string };

/** Reads the text of a `keybindings.json` (see the file's head). */
export function readKeybindings(text: string): FileRead {
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch (error) {
		return { kind: "broken", error: error instanceof Error ? error.message : String(error) };
	}
	if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
		return { kind: "broken", error: "not an object of entries by command id" };
	const changes: Record<string, StoredChange> = {};
	const skipped: Record<string, string> = {};
	for (const [command, entry] of Object.entries(parsed)) {
		if (command === SCHEMA_KEY) continue;
		const refusal = checkValue(StoredChangeSchema, entry) ?? badKey(entry as StoredChange);
		// Checked just above: the entry is a change.
		if (refusal === undefined) changes[command] = entry as StoredChange;
		else skipped[command] = refusal;
	}
	return { kind: "read", changes, skipped };
}

/** The key naming the file's JSON schema, which an editor reads and Pi doesn't. */
const SCHEMA_KEY = "$schema";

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
