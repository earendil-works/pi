// The Changes pane's piece (`changes-route.ts`): a conversation's key round-trips as its one segment, none is the
// view's own conversation, and a segment no conversation's key is malformed.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { changesRoute } from "../changes-route.ts";

const SUB = ids.conversation("7");

describe("the Changes pane's piece", () => {
	it("round-trips a conversation, and none as the view's own", () => {
		assert.deepEqual(changesRoute.format(SUB), [SUB]);
		assert.deepEqual(changesRoute.parse([SUB]), { value: SUB, inner: [] });
		assert.deepEqual(changesRoute.format(undefined), []);
		assert.deepEqual(changesRoute.parse([]), { value: undefined, inner: [] });
	});

	it("is malformed with a segment no conversation's key", () => {
		assert.equal(changesRoute.parse(["main"]), undefined);
		assert.equal(changesRoute.parse(["0"]), undefined);
	});
});
