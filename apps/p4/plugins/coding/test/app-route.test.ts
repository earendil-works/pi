// The coding app's piece (`app-route.ts`, ERNDL-1279): none is its main area (every segment the hosted view's piece),
// `~settings` the level's settings screen with nothing after it (more is malformed: the page's start replaces it), and
// each value formats back to the segments it parses from.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { codingRoute } from "../app-route.ts";

describe("the coding app's route", () => {
	it("parses the main area, its hosted view's piece and the settings screen; formats them back", () => {
		assert.deepEqual(codingRoute.parse([]), { value: "main", inner: [] });
		assert.deepEqual(codingRoute.parse(["checklist", "x"]), { value: "main", inner: ["checklist", "x"] });
		assert.deepEqual(codingRoute.parse(["~settings"]), { value: "settings", inner: [] });
		assert.equal(codingRoute.parse(["~settings", "x"]), undefined);
		assert.deepEqual(codingRoute.format("main"), []);
		assert.deepEqual(codingRoute.format("settings"), ["~settings"]);
	});
});
