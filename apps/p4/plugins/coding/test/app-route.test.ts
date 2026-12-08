// The coding app's piece (`app-route.ts`): none is its main area (every segment the hosted view's piece), `~settings`
// the level's settings sheet on its list, `~settings/<id>` on one section (an id of a plugin name's characters; any
// other text, or more after it, is malformed: the page's start replaces it), `~side/<part>` a session's side pane on
// that entry with the entry's own piece after it (`~side` without a part is malformed), and each value formats back to
// the segments it parses from. Whether a well-formed id names a section here is the sheet's (it replaces an unknown one
// with the list in place: `settings-sheet.test.ts`).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { codingRoute, MAIN, SETTINGS_LIST } from "../app-route.ts";

describe("the coding app's route", () => {
	it("parses the main area, its hosted view's piece, the settings sheet and a section; formats them back", () => {
		assert.deepEqual(codingRoute.parse([]), { value: MAIN, inner: [] });
		assert.deepEqual(codingRoute.parse(["checklist", "x"]), { value: MAIN, inner: ["checklist", "x"] });
		assert.deepEqual(codingRoute.parse(["~settings"]), { value: SETTINGS_LIST, inner: [] });
		assert.deepEqual(codingRoute.parse(["~settings", "pi.tools.tools"]), {
			value: { kind: "settings", section: "pi.tools.tools" },
			inner: [],
		});
		assert.deepEqual(codingRoute.format(MAIN), []);
		assert.deepEqual(codingRoute.format(SETTINGS_LIST), ["~settings"]);
		assert.deepEqual(codingRoute.format({ kind: "settings", section: "acme.ports.ports" }), [
			"~settings",
			"acme.ports.ports",
		]);
	});

	it("refuses a section that isn't an id, and anything after one", () => {
		for (const segments of [
			["~settings", "Tools"],
			["~settings", "a/b"],
			["~settings", "a~b"],
			["~settings", ""],
			["~settings", "pi.tools.tools", "x"],
		])
			assert.equal(codingRoute.parse(segments), undefined, segments.join("/"));
	});

	it("parses a side entry with its own piece after it; `~side` alone is malformed; formats it back", () => {
		assert.deepEqual(codingRoute.parse(["~side", "pi.files.pane", "m1", "src", "app.ts"]), {
			value: { kind: "side", part: "pi.files.pane" },
			inner: ["m1", "src", "app.ts"],
		});
		assert.deepEqual(codingRoute.parse(["~side", "pi.files.pane"]), {
			value: { kind: "side", part: "pi.files.pane" },
			inner: [],
		});
		assert.equal(codingRoute.parse(["~side"]), undefined);
		assert.deepEqual(codingRoute.format({ kind: "side", part: "pi.files.pane" }), ["~side", "pi.files.pane"]);
	});
});
