// The harness plugin's shared names (`contract.ts`, target §9): a conversation's key is Durable's id as decimal text,
// the main conversation's is the root's; a location names a machine and a full folder path, which its schema checks.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ConversationKey, conversationKey, Location, MAIN_CONVERSATION } from "@earendil-works/p4/v1";
import { checkValue } from "@earendil-works/p4/v1/server";
import { type ConversationId, ROOT_CONVERSATION_ID } from "@earendil-works/p4/v1/worker";

describe("conversation keys", () => {
	it("spell Durable's id as decimal text, the main conversation as the root's", () => {
		assert.equal(MAIN_CONVERSATION, conversationKey(ROOT_CONVERSATION_ID));
		assert.equal(conversationKey(42 as ConversationId), "42");
		assert.equal(checkValue(ConversationKey, "42"), undefined);
		assert.notEqual(checkValue(ConversationKey, "042"), undefined);
	});
});

describe("locations", () => {
	it("take a full folder path on a named machine: a relative or empty folder and an empty machine are refused", () => {
		assert.equal(checkValue(Location, { machine: "m1", folder: "/home/leo/p3" }), undefined);
		assert.equal(checkValue(Location, { machine: "m1", folder: "/" }), undefined);
		assert.notEqual(checkValue(Location, { machine: "m1", folder: "home/leo" }), undefined);
		assert.notEqual(checkValue(Location, { machine: "m1", folder: "~/p3" }), undefined);
		assert.notEqual(checkValue(Location, { machine: "m1", folder: "" }), undefined);
		assert.notEqual(checkValue(Location, { machine: "", folder: "/home/leo" }), undefined);
	});
});
