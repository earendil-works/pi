// A `keybindings.json` layer's entries (`keybindings-file.ts`): the value the config reader parsed (`$schema` dropped
// there), an object of entries by command id; an entry that isn't a change, or holds a key that doesn't parse, is
// skipped with why, the others kept; command ids aren't checked.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { entriesOf } from "../keybindings-file.ts";

describe("entriesOf", () => {
	it("reads each entry, keys as written, args and inKeptViews kept, unknown command ids kept", () => {
		const value = {
			"pi.terminals.new-terminal": { add: ["mod+t"], remove: ["mod+shift+t"] },
			"pi.sessions.open": { add: [{ key: "mod+1", args: { session: "s1" } }] },
			"acme.tools.run": { add: [{ key: "shift+mod+r", inKeptViews: true }] },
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
		});
		assert.deepEqual(read.changes, { "pi.chrome.text-reset": { remove: ["mod+0"] } }, "only the good entry kept");
		assert.deepEqual(Object.keys(read.skipped).sort(), [
			"a.b.bad-add",
			"a.b.bad-add-object",
			"a.b.bad-remove",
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

	it("has no changes for no entries", () => {
		assert.deepEqual(entriesOf({}), { changes: {}, skipped: {} });
	});
});
