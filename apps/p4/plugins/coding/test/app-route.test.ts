// The coding app's piece (`app-route.ts`): none is its main area (every segment the hosted view's piece), `~settings`
// the focus's Settings face (anything after it is malformed: the page's start replaces it), `~side/<part>` a session's
// area's focused side entry with the entry's own piece after it, `~thing/<thing>` its focused thing with that view's
// piece after it (`~side` or `~thing` without a name is malformed), `~c/<conversation>` a subagent's conversation in
// the transcript (a key that isn't a conversation's, or more after it, malformed), and each value formats back to the
// segments it parses from.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/p4/v1/testing";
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
			["~settings", "pi.tools.tools"],
			["~settings", ""],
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

	it("parses a thing with its view's piece after it; `~thing` alone is malformed; formats it back", () => {
		assert.deepEqual(codingRoute.parse(["~thing", "t1", "notes", "2"]), {
			value: { kind: "thing", thing: "t1" },
			inner: ["notes", "2"],
		});
		assert.equal(codingRoute.parse(["~thing"]), undefined);
		assert.equal(codingRoute.parse(["~thing", ""]), undefined);
		assert.deepEqual(codingRoute.format({ kind: "thing", thing: ids.thing("t1") }), ["~thing", "t1"]);
	});

	it("parses a subagent's conversation by its key alone; formats it back (ERNDL-1631)", () => {
		assert.deepEqual(codingRoute.parse(["~c", "7"]), {
			value: { kind: "conversation", conversation: "7" },
			inner: [],
		});
		for (const segments of [["~c"], ["~c", "07"], ["~c", "x"], ["~c", "7", "more"]])
			assert.equal(codingRoute.parse(segments), undefined, segments.join("/"));
		assert.deepEqual(codingRoute.format({ kind: "conversation", conversation: ids.conversation("7") }), ["~c", "7"]);
	});
});
