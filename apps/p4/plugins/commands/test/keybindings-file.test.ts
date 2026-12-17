// A `keybindings.json` layer's entries (`keybindings-file.ts`): the value the config reader parsed (`$schema` dropped
// there), an object of entries by command id; an entry that isn't a change, or holds a key that doesn't parse, is
// skipped with why, the others kept; command ids aren't checked.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { entriesOf } from "../keybindings-file.ts";

describe("entriesOf", () => {
	it("reads each entry, keys as written, args kept, unknown command ids kept", () => {
		const value = {
			"pi.terminals.new-terminal": { add: ["mod+t"], remove: ["mod+shift+t"] },
			"pi.sessions.open": { add: [{ key: "mod+1", args: { session: "s1" } }] },
			"acme.tools.run": { add: [{ key: "shift+mod+r" }] },
			"no.such.command": { remove: ["mod+0"] },
		};
		assert.deepEqual(entriesOf(value), { changes: value, skipped: {} });
	});

	it("skips an entry that isn't a change or holds a key that doesn't parse, keeping the others", () => {
		const read = entriesOf({
			"pi.chrome.text-reset": { remove: ["mod+0"] },
			"a.b.not-a-change": ["mod+t"],
			"a.b.null": null,
			"a.b.bad-add": { add: ["mod+nope"] },
			"a.b.bad-add-object": { add: [{ key: "mod+nope", args: 1 }] },
			"a.b.bad-remove": { remove: ["mod+k+k"], add: ["mod+k"] },
			"a.b.unknown-field": { add: ["mod+j"], keys: ["mod+j"] },
			"a.b.kept-views": { add: [{ key: "mod+j", inKeptViews: true }] },
		});
		assert.deepEqual(read.changes, { "pi.chrome.text-reset": { remove: ["mod+0"] } }, "only the good entry kept");
		assert.deepEqual(Object.keys(read.skipped).sort(), [
			"a.b.bad-add",
			"a.b.bad-add-object",
			"a.b.bad-remove",
			"a.b.kept-views",
			"a.b.not-a-change",
			"a.b.null",
			"a.b.unknown-field",
		]);
		for (const reason of Object.values(read.skipped)) assert.ok(reason.length > 0, "each skip says why");
	});

	it("never quotes an entry's args in a reason", () => {
		const read = entriesOf({ "a.b.c": { add: [{ key: "mod+nope", args: { token: "SECRET-MARKER" } }] } });
		assert.doesNotMatch(read.skipped["a.b.c"] ?? "", /SECRET-MARKER/);
	});

	// Astra, code review: the key parser's reason quoted the rejected key into `pi-roam config`'s report.
	it("says why in fixed words, the bad key's list and place, never its text", () => {
		const read = entriesOf({
			"acme.add": { add: ["mod+k", "mod+NOT_A_KEY"] },
			"acme.remove": { remove: ["mod+NOT_A_KEY"] },
			"acme.shape": { add: "NOT_A_KEY" },
		});
		assert.deepEqual(read.skipped, {
			"acme.add": "add, key 2: not a key",
			"acme.remove": "remove, key 1: not a key",
			"acme.shape": "not a change of keys: an object with lists add and remove",
		});
	});

	it("has no changes for no entries", () => {
		assert.deepEqual(entriesOf({}), { changes: {}, skipped: {} });
	});
});
