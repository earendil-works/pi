// The Pi's and the device policy's `keybindings.json` as the commands plugin declares it to the config reader (target
// §21, "Commands and keys"; target §28): comments and trailing commas taken; the entries raw, each checked by the plugin
// (`keybindings-file.ts`), so one bad entry is skipped and reported, never the whole file dropped; what `p4 config` may
// show: a key's text, whether it reaches into kept views and whether it has args, never the args (any JSON a handler
// takes).

import { type JsonValue, map, parseKey, unknown } from "@earendil-works/p4/v1";
import { defineConfigFile } from "@earendil-works/p4/v1/server";
import { commandsPlugin } from "./plugin.ts";

/** The reporter of the file's entries (`pi-keys-server.ts`): `p4 config check` waits for its report. */
export const KEYS_REPORTER = commandsPlugin.id("keys");

/** The Pi's `keybindings.json` and the device policy's, both layers apart. */
export const KeybindingsFile = defineConfigFile({
	name: "keybindings.json",
	format: "jsonc",
	// A file that isn't an object is a schema problem (held, never zero entries); its entries arrive whole.
	schema: map(unknown()),
	display: { "/*/remove": removedLabel, "/*/add/*": keyLabel },
	reporters: [KEYS_REPORTER],
});

/** A key's label for output: its text, whether it reaches into kept views and whether it has args, never the args. */
// A trust boundary: the file's raw entry, checked here by its shape.
function keyLabel(key: JsonValue): JsonValue {
	const object = key !== null && typeof key === "object" && !Array.isArray(key) ? key : undefined;
	const written = typeof key === "string" ? key : object?.key;
	if (typeof written !== "string") return NOT_A_KEY;
	const parsed = parseKey(written);
	if (parsed.kind === "invalid") return NOT_A_KEY;
	const notes = [
		...(object?.inKeptViews === true ? ["in kept views"] : []),
		...(object?.args !== undefined ? ["with args"] : []),
	];
	return notes.length === 0 ? parsed.text : `${parsed.text} (${notes.join(", ")})`;
}

/** The keys an entry removes, each by its text; anything else as no key. */
// A trust boundary: the file's raw entry, checked here by its shape.
function removedLabel(removed: JsonValue): JsonValue {
	if (!Array.isArray(removed)) return NOT_A_KEY;
	return removed.map((key) => {
		const parsed = typeof key === "string" ? parseKey(key) : undefined;
		return parsed?.kind === "key" ? parsed.text : NOT_A_KEY;
	});
}

const NOT_A_KEY = "(not a key)";
