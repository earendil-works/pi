// What the commands plugin's own facets share (target §21, "Commands and keys"): the shape of a key change as stored
// (one entry per command id, keys added and default keys removed), the person's preference `pi.commands.keys` (the
// editor writes it, the page merges it into the base's `KeyRules`), and the Pi's and the device policy's
// `keybindings.json` as the server serves them: their changes to every person signed in (`PiKeys`), how each layer
// stands to its owners only (`PiKeysFile`: its paths, and why entries are skipped or it can't be read, which nobody else
// sees).

import {
	arr,
	bool,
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
 * The person's changes to the keys, per command id, applied after the Pi's; none by default. A key says no kept views:
 * which keys a terminal keeps is its scope's rule, never a key's.
 */
export const Keys = commandsPlugin.preference<StoredChanges>("keys", {
	version: 1,
	schema: StoredChangesSchema,
	default: {},
});

/**
 * The Pi's `keybindings.json` for every person signed in, followed live: its changes in effect (`keys`: the file's, a
 * skipped entry left out; while it can't be read, its last good changes since the server's start; none without a
 * file), and the device policy's (`admin`, the same rules), which apply below the Pi's.
 */
export const PiKeys = commandsPlugin.remote("pi-keys", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ person: PersonId }),
	state: { keys: StoredChangesSchema, admin: StoredChangesSchema },
});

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

/** The Pi's file for its owners only (`admitOwner`): how each layer stands (`KeysLayerStatus`). */
export const PiKeysFile = commandsPlugin.remote("pi-keys-file", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	// An owner-only object's admission carries no data.
	admission: obj({}),
	state: { layers: obj({ admin: KeysLayerStatus, pi: KeysLayerStatus }) },
});
