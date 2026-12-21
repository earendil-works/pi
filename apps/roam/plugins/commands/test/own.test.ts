// The person's keys preference (`own.ts`, `Keys`): a version 1 value opens at version 2 without any key's
// `inKeptViews`, its args and removals as they were, and passes version 2's schema.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checkValue } from "@earendil-works/pi-roam/v1";
import { Keys } from "../own.ts";

describe("Keys", () => {
	it("opens a version 1 value without inKeptViews, keeping keys, args and removals", () => {
		const old = {
			"pi.layout.focus-left": { add: [{ key: "ctrl+h", inKeptViews: true }], remove: ["mod+; left"] },
			"pi.layout.tab": { add: [{ key: "alt+1", args: 1, inKeptViews: true }, "alt+0"] },
			"pi.chrome.text-reset": { remove: ["mod+0"] },
		};
		const opened = Keys.migrate?.(old, 1);
		assert.deepEqual(opened, {
			"pi.layout.focus-left": { add: [{ key: "ctrl+h" }], remove: ["mod+; left"] },
			"pi.layout.tab": { add: [{ key: "alt+1", args: 1 }, "alt+0"] },
			"pi.chrome.text-reset": { remove: ["mod+0"] },
		});
		assert.equal(checkValue(Keys.schema, opened), undefined, "version 2's schema takes it");
	});
});
