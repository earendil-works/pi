// A `keybindings.json`'s text read (`keybindings-file.ts`): an object of entries by command id, `$schema` left aside;
// a text that isn't JSON or isn't an object is broken whole; an entry that isn't a change, or holds a key that doesn't
// parse, is skipped with why, the others kept; command ids aren't checked.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readKeybindings } from "../keybindings-file.ts";

describe("readKeybindings", () => {
	it("reads each entry, keys as written, args and inKeptViews kept, $schema left aside", () => {
		const text = JSON.stringify({
			$schema: "https://pi.dev/schemas/p4-keys.json",
			"pi.terminals.new-terminal": { add: ["mod+t"], remove: ["mod+shift+t"] },
			"pi.sessions.open": { add: [{ key: "mod+1", args: { session: "s1" } }] },
			"acme.tools.run": { add: [{ key: "shift+mod+r", inKeptViews: true }] },
			"no.such.command": { remove: ["mod+0"] },
		});
		assert.deepEqual(readKeybindings(text), {
			kind: "read",
			changes: {
				"pi.terminals.new-terminal": { add: ["mod+t"], remove: ["mod+shift+t"] },
				"pi.sessions.open": { add: [{ key: "mod+1", args: { session: "s1" } }] },
				"acme.tools.run": { add: [{ key: "shift+mod+r", inKeptViews: true }] },
				"no.such.command": { remove: ["mod+0"] },
			},
			skipped: {},
		});
	});

	it("skips an entry that isn't a change or holds a key that doesn't parse, keeping the others", () => {
		const read = readKeybindings(
			JSON.stringify({
				"pi.chrome.text-reset": { remove: ["mod+0"] },
				"a.b.not-a-change": ["mod+t"],
				"a.b.bad-add": { add: ["mod+nope"] },
				"a.b.bad-remove": { remove: ["mod+k+k"], add: ["mod+k"] },
			}),
		);
		assert.equal(read.kind, "read");
		if (read.kind !== "read") return;
		assert.deepEqual(read.changes, { "pi.chrome.text-reset": { remove: ["mod+0"] } });
		assert.deepEqual(Object.keys(read.skipped).sort(), ["a.b.bad-add", "a.b.bad-remove", "a.b.not-a-change"]);
	});

	it("is broken whole for a text that isn't JSON, or isn't an object of entries", () => {
		assert.equal(readKeybindings("{ not json").kind, "broken");
		assert.equal(readKeybindings("[]").kind, "broken");
		assert.equal(readKeybindings("null").kind, "broken");
		assert.equal(readKeybindings('"mod+k"').kind, "broken");
	});
});
