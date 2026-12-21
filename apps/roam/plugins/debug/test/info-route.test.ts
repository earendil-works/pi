// The Session Info pane's piece (`info-route.ts`): a section and a conversation round-trip, none is the overview of the
// bound conversation, and a segment that is no section or no conversation's key is malformed.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { INFO_START, infoRoute } from "../info-route.ts";

// A conversation's key as `conversationKey` makes them: Durable's id in decimal.
const KEY = "3" as ConversationKey;

describe("the pane's piece", () => {
	it("is the overview without segments, and formats it as none", () => {
		assert.deepEqual(infoRoute.parse([]), { value: INFO_START, inner: [] });
		assert.deepEqual(infoRoute.format(INFO_START), []);
	});

	it("round-trips a section alone and with a conversation", () => {
		assert.deepEqual(infoRoute.format({ section: "trace" }), ["trace"]);
		assert.deepEqual(infoRoute.parse(["trace"]), { value: { section: "trace" }, inner: [] });
		assert.deepEqual(infoRoute.format({ section: "overview", conversation: KEY }), ["overview", KEY]);
		assert.deepEqual(infoRoute.parse(["prompt", KEY]), {
			value: { section: "prompt", conversation: KEY },
			inner: [],
		});
	});

	it("is malformed for an unknown section, a key no conversation has, or a third segment", () => {
		assert.equal(infoRoute.parse(["secrets"]), undefined);
		assert.equal(infoRoute.parse(["trace", "0"]), undefined);
		assert.equal(infoRoute.parse(["trace", "x"]), undefined);
		assert.equal(infoRoute.parse(["trace", KEY, "more"]), undefined);
	});
});
