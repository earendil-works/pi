// A view's route over a piece (`hosted-route.ts`), its parse: a piece read with the view's shape gives its value and
// what follows; a malformed piece gives the start, with the start's segments to replace it by; a view with no shape
// has no segments, any it is given replaced by none. Segments compare in order, never serialized.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import "@earendil-works/pi-roam/v1";
import type { RouteShape } from "@earendil-works/pi-roam/v1/web";
import { parsePiece, sameSegments } from "../../src/things/hosted-route.ts";

/** A tab name, then what its pane shows: `["t1", ...]`; a name is `t` and digits. */
const TABS: RouteShape<string | undefined> = {
	parse: (segments) => {
		const [first, ...inner] = segments;
		if (first === undefined) return { value: undefined, inner: [] };
		return /^t\d+$/.test(first) ? { value: first, inner } : undefined;
	},
	format: (tab) => (tab === undefined ? [] : [tab]),
};

describe("parsePiece", () => {
	it("reads a piece's own segments and leaves the rest as inner", () => {
		assert.deepEqual(parsePiece(TABS, ["t1", "item", "x"]), {
			value: "t1",
			inner: ["item", "x"],
			malformed: undefined,
		});
		assert.deepEqual(parsePiece(TABS, []), { value: undefined, inner: [], malformed: undefined });
	});

	it("gives a malformed piece the start, to be replaced by the start's segments", () => {
		assert.deepEqual(parsePiece(TABS, ["nope"]), { value: undefined, inner: [], malformed: [] });
	});

	it("gives a view with no shape no segments, replacing any it is given", () => {
		assert.deepEqual(parsePiece(undefined, []), { value: undefined, inner: [], malformed: undefined });
		assert.deepEqual(parsePiece(undefined, ["stray"]), { value: undefined, inner: [], malformed: [] });
	});
});

describe("sameSegments", () => {
	it("compares segment by segment", () => {
		assert.ok(sameSegments(["a", "b"], ["a", "b"]));
		assert.ok(!sameSegments(["a", "b"], ["a"]));
		assert.ok(!sameSegments(["a/b"], ["a", "b"]));
	});
});
