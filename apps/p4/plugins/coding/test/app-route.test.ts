// The coding app's piece (`app-route.ts`): none is its main area (every segment the hosted view's piece), `~settings`
// the focus's Settings face (anything after it is malformed: the page's start replaces it), `~side/<part>` a session's
// side pane on that entry with the entry's own piece after it (`~side` without a part is malformed), and each value
// formats back to the segments it parses from.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { codingRoute, MAIN, SETTINGS } from "../app-route.ts";

describe("the coding app's route", () => {
	it("parses the main area, its hosted view's piece and the Settings face; formats them back", () => {
		assert.deepEqual(codingRoute.parse([]), { value: MAIN, inner: [] });
		assert.deepEqual(codingRoute.parse(["checklist", "x"]), { value: MAIN, inner: ["checklist", "x"] });
		assert.deepEqual(codingRoute.parse(["~settings"]), { value: SETTINGS, inner: [] });
		assert.deepEqual(codingRoute.format(MAIN), []);
		assert.deepEqual(codingRoute.format(SETTINGS), ["~settings"]);
	});

	it("refuses anything after `~settings`", () => {
		for (const segments of [
			["~settings", "p4.tools.tools"],
			["~settings", ""],
		])
			assert.equal(codingRoute.parse(segments), undefined, segments.join("/"));
	});

	it("parses a side entry with its own piece after it; `~side` alone is malformed; formats it back", () => {
		assert.deepEqual(codingRoute.parse(["~side", "p4.files.pane", "m1", "src", "app.ts"]), {
			value: { kind: "side", part: "p4.files.pane" },
			inner: ["m1", "src", "app.ts"],
		});
		assert.deepEqual(codingRoute.parse(["~side", "p4.files.pane"]), {
			value: { kind: "side", part: "p4.files.pane" },
			inner: [],
		});
		assert.equal(codingRoute.parse(["~side"]), undefined);
		assert.deepEqual(codingRoute.format({ kind: "side", part: "p4.files.pane" }), ["~side", "p4.files.pane"]);
	});
});
