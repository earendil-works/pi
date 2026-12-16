// The history handoff card names the attempt; the committed marker, not the step, shows its note.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/p4/v1/testing";
import type { ToolCall } from "@earendil-works/p4/v1/web/transcript";
import { HANDOFF_CARD } from "../handoff-card.ts";
import { messages } from "../messages.ts";
import { HISTORY_HANDOFF_TOOL } from "../own.ts";

const CALL: ToolCall = {
	name: HISTORY_HANDOFF_TOOL,
	toolCall: "call-1",
	args: { kind: "object", value: { text: "Start from here." } },
	status: "done",
	session: ids.session("session"),
	output: "",
	images: [],
	diagnostics: [],
};

describe("the history handoff card", () => {
	it("names the attempt without claiming it succeeded", () => {
		assert.deepEqual(
			HANDOFF_CARD.running?.({ ...CALL, status: "running" })?.verb,
			messages.message("cardHandingOff"),
		);
		assert.deepEqual(HANDOFF_CARD.describe?.(CALL), { kind: "agent", verb: messages.message("cardHandoff") });
		assert.deepEqual(HANDOFF_CARD.describe?.({ ...CALL, status: "error" }), HANDOFF_CARD.describe?.(CALL));
	});

	it("leaves the note to the marker instead of repeating it in the step or as a result", () => {
		assert.equal(HANDOFF_CARD.input?.(CALL), null);
		assert.equal(HANDOFF_CARD.result, undefined);
	});
});
