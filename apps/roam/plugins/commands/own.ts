// What the commands plugin's own facets share (target §21, "Commands and keys"): the shape of a key change as stored
// (one entry per command id, keys added and default keys removed), the person's preference `pi.commands.keys` (the
// editor writes it, the page merges it into the base's `KeyRules`), and the Pi's and the device policy's
// `keybindings.json` as the server serves them: their changes to every person signed in (`PiKeys`), how each layer
// stands to its owners only (`PiKeysFile`: its paths, and why entries are skipped or it can't be read, which nobody else
// sees).

import {
	arr,
	bool,
	evolve,
	type JsonValue,
	lit,
	map,
	obj,
	opt,
	PersonId,
	type Schema,
	Server,
	type Static,
	str,
	union,
	unknown,
} from "@earendil-works/pi-roam/v1";
import { commandsPlugin } from "./plugin.ts";

/** A key as stored: its text, or with the args it hands the handler. */
// Written mutable, as JSON's types are (`JsonValue`): never changed once made, as every value handed to Chord.
export type StoredKey = string | { key: string; args?: JsonValue };

/** One command's change as stored: keys added, default keys removed (by their text). */
export type StoredChange = { add?: StoredKey[]; remove?: string[] };

/** Changes by command id: a person's preference, the Pi's file. */
export type StoredChanges = { [command: string]: StoredChange };

/** A key's text on the wire: a key is short, two steps at most. */
const KeyText = str({ min: 1, max: 64 });

/** A key as stored (see `StoredKey`). */
const StoredKeySchema = union([KeyText, obj({ key: KeyText, args: opt(unknown()) })]);

/** One command's change, bounded on the wire. */
export const StoredChangeSchema = obj({
	add: opt(arr(StoredKeySchema, { max: 50 })),
	remove: opt(arr(KeyText, { max: 50 })),
});

/** Changes by command id (see `StoredChanges`). */
// `args` is any value the wire carries, which is JSON: a preference's read checks the whole value is (`isJsonValue`).
export const StoredChangesSchema = map(StoredChangeSchema) as Schema<StoredChanges>;

/**
 * The person's changes to the keys, per command id, applied after the Pi's; none by default. Version 2 drops a key's
 * `inKeptViews` (`withoutKeptViews`): which keys a terminal keeps is its scope's rule, never a key's.
 */
export const Keys = commandsPlugin.preference<StoredChanges>("keys", {
	version: 2,
	schema: StoredChangesSchema,
	default: {},
	migrate: (old) => withoutKeptViews(old as StoredChangesV1),
});

/** A version 1 value: a key may say `inKeptViews`. */
type StoredChangesV1 = {
	[command: string]: { add?: (string | { key: string; args?: JsonValue; inKeptViews?: true })[]; remove?: string[] };
};

/** `changes` (version 1, checked by its schema when stored) without any key's `inKeptViews`. */
function withoutKeptViews(changes: StoredChangesV1): StoredChanges {
	const next: StoredChanges = {};
	for (const [command, change] of Object.entries(changes)) {
		const add = change.add?.map((key) =>
			typeof key === "string" ? key : { key: key.key, ...(key.args === undefined ? {} : { args: key.args }) },
		);
		next[command] = { ...change, ...(add === undefined ? {} : { add }) };
	}
	return next;
}

/**
 * The Pi's `keybindings.json` for every person signed in, followed live: its changes in effect (`keys`: the file's, a
 * skipped entry left out; while it can't be read, its last good changes since the server's start; none without a
 * file), and the device policy's (`admin`, the same rules), which apply below the Pi's.
 */
const PiKeysV1 = commandsPlugin.remote("pi-keys", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ person: PersonId }),
	state: { keys: StoredChangesSchema },
});

/** The Pi's and the device policy's keys (see `PiKeysV1`); version 2 adds `admin`. */
export const PiKeys = evolve(PiKeysV1, (e) => e.addState("admin", StoredChangesSchema));

/**
 * How one layer of `keybindings.json` stands: read (its sources' paths as found, whether a source's last good content
 * stands in for bytes that fail, the entries skipped: why, by command id), absent, or unreadable (its paths, the reader's
 * value-free problems, and whether its last good changes since the server's start apply).
 */
export const KeysLayerStatus = union([
	obj({ kind: lit("read"), paths: arr(str()), kept: bool(), skipped: map(str()) }),
	obj({ kind: lit("absent") }),
	obj({ kind: lit("unreadable"), paths: arr(str()), problems: arr(str()), held: bool() }),
]);

/** How one layer of the file stands (see `KeysLayerStatus`). */
export type KeysLayerStatus = Static<typeof KeysLayerStatus>;

/** How a page from before version 2 read the Pi's layer: missing, read with its skipped entries, or broken. */
const FileStatusV1 = union([
	obj({ kind: lit("reading") }),
	obj({ kind: lit("missing") }),
	obj({ kind: lit("read"), skipped: map(str()) }),
	obj({ kind: lit("broken"), error: str(), lastGood: bool() }),
]);

/** The Pi's file for its owners only (`admitOwner`), version 1: where it is, and how it stands. */
const PiKeysFileV1 = commandsPlugin.remote("pi-keys-file", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	// An owner-only object's admission carries no data.
	admission: obj({}),
	state: { path: str(), status: FileStatusV1 },
});

/** The file for its owners only: how each layer stands (`KeysLayerStatus`); version 2 replaces `path` and `status`. */
export const PiKeysFile = evolve(PiKeysFileV1, (e) =>
	e
		.removeState("path")
		.removeState("status")
		.addState("layers", obj({ admin: KeysLayerStatus, pi: KeysLayerStatus })),
);

/** A layer's status as version 1 showed the Pi's: its first path, and its status in version 1's words. */
export function statusV1(pi: KeysLayerStatus): { readonly path: string; readonly status: Static<typeof FileStatusV1> } {
	switch (pi.kind) {
		case "read":
			// An edit that can't be used, its last good content standing: version 1's broken file with its last good.
			if (pi.kept) {
				const path = pi.paths[0] ?? "keybindings.json";
				return { path, status: { kind: "broken", error: "the newest edit can't be used", lastGood: true } };
			}
			return { path: pi.paths[0] ?? "keybindings.json", status: { kind: "read", skipped: pi.skipped } };
		case "absent":
			return { path: "keybindings.json", status: { kind: "missing" } };
		case "unreadable":
			return {
				path: pi.paths[0] ?? "keybindings.json",
				status: { kind: "broken", error: pi.problems.join("; "), lastGood: pi.held },
			};
	}
}
