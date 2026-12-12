// A call's step (`call-step.ts`): its input, from arguments kept only cut (a settled script's long call) their cut
// text whatever its card would make of whole ones, else its card's, else its arguments as JSON.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/p4/v1/testing";
import { stepInput } from "../call-step.ts";
import type { ToolCall, ToolCard } from "../contract.web.ts";

/** A bash call as its step gets it. */
const CALL: ToolCall = {
	name: "bash",
	args: { kind: "object", value: { command: "ls" } },
	status: "done",
	session: ids.session("s"),
	toolCall: "c1/c1",
	output: "",
	images: [],
	diagnostics: [],
};

/** A card's input as bash's: the `command` argument, in bash (empty when it can't read one). */
const BASH: ToolCard = {
	input: (call) => ({
		code: call.args.kind === "object" && typeof call.args.value.command === "string" ? call.args.value.command : "",
		language: "bash",
	}),
};

describe("a call's step input", () => {
	it("is its card's from whole arguments, else its arguments as JSON", () => {
		assert.deepEqual(stepInput(BASH, CALL), { code: "ls", language: "bash" });
		assert.deepEqual(stepInput(undefined, CALL), { code: '{\n  "command": "ls"\n}', language: "json" });
		assert.equal(stepInput(undefined, { ...CALL, args: { kind: "object", value: {} } }), null);
	});

	// Astra, round 1: a settled script's bash call longer than code mode's preview showed an empty Input.
	it("is the cut text of arguments kept only cut, whatever the card", () => {
		const text = `{"command":"echo ${"word ".repeat(40)}`;
		const cut: ToolCall = { ...CALL, args: { kind: "cut", text } };
		assert.deepEqual(stepInput(BASH, cut), { code: text });
		assert.deepEqual(stepInput(undefined, cut), { code: text });
	});
});
