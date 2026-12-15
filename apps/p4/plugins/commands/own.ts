// What the commands plugin's own facets share (target §21, "Commands and keys"): the shape of a key change as stored
// (one entry per command id, keys added and default keys removed), the person's preference `pi.commands.keys` (the
// editor writes it, the page merges it into the base's `KeyRules`), and the Pi's `keybindings.json` as the server
// serves it: its changes to every person signed in (`PiKeys`), how the file stands to its owners only (`PiKeysFile`: its
// path, and why it is skipped or broken, which nobody else sees).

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
} from "@earendil-works/p4/v1";
import { commandsPlugin } from "./plugin.ts";

/** A key as stored: its text, or with the args it hands the handler and whether it reaches into a view keeping Ctrl. */
// Written mutable, as JSON's types are (`JsonValue`): never changed once made, as every value handed to Chord.
export type StoredKey = string | { key: string; args?: JsonValue; inKeptViews?: true };

/** One command's change as stored: keys added, default keys removed (by their text). */
export type StoredChange = { add?: StoredKey[]; remove?: string[] };

/** Changes by command id: a person's preference, the Pi's file. */
export type StoredChanges = { [command: string]: StoredChange };

/** A key's text on the wire: a key is short, two steps at most. */
const KeyText = str({ min: 1, max: 64 });

/** A key as stored (see `StoredKey`). */
const StoredKeySchema = union([KeyText, obj({ key: KeyText, args: opt(unknown()), inKeptViews: opt(lit(true)) })]);

/** One command's change, bounded on the wire. */
export const StoredChangeSchema = obj({
	add: opt(arr(StoredKeySchema, { max: 50 })),
	remove: opt(arr(KeyText, { max: 50 })),
});

/** Changes by command id (see `StoredChanges`). */
// `args` is any value the wire carries, which is JSON: a preference's read checks the whole value is (`isJsonValue`).
export const StoredChangesSchema = map(StoredChangeSchema) as Schema<StoredChanges>;

/** The person's changes to the keys, per command id, applied after the Pi's; none by default. */
export const Keys = commandsPlugin.preference<StoredChanges>("keys", {
	version: 1,
	schema: StoredChangesSchema,
	default: {},
});

/** The file's name, in the Pi's config folder beside `pi.json`. */
export const KEYBINDINGS_FILE = "keybindings.json";

/**
 * The Pi's `keybindings.json` for every person signed in: its changes in effect (the file's, a skipped entry left out;
 * the last good file's while the file can't be read; none without a file), followed live.
 */
export const PiKeys = commandsPlugin.remote("pi-keys", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ person: PersonId }),
	state: { keys: StoredChangesSchema },
});

/**
 * How the Pi's file stands: being read (the moment after the server's object for it went live); none there; read, with the entries skipped (a key that doesn't parse, an entry that isn't
 * one: the reason per command id); or broken (it isn't JSON, or isn't an object of entries: why), the last good file's
 * changes in effect (`lastGood`) or none.
 */
export const FileStatus = union([
	obj({ kind: lit("reading") }),
	obj({ kind: lit("missing") }),
	obj({ kind: lit("read"), skipped: map(str()) }),
	obj({ kind: lit("broken"), error: str(), lastGood: bool() }),
]);

/** How the Pi's file stands (see `FileStatus`). */
export type FileStatus = Static<typeof FileStatus>;

/** The Pi's file for its owners only (`admitOwner`): where it is, and how it stands. */
export const PiKeysFile = commandsPlugin.remote("pi-keys-file", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	// An owner-only object's admission carries no data.
	admission: obj({}),
	state: { path: str(), status: FileStatus },
});
