// Code mode's card (ERNDL-1278 test 5, its words): "Ran a script", "Running a script" while it runs, and its summary
// counting the scripts. Its detail (the calls' count, the script, each nested call by its own tool's card) is drawn in
// the coding app's page cases.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { codemodeWords } from "../codemode-card.ts";
import type { CardCall } from "../contract.web.ts";

/** A script's call as the card's words get it. */
const CALL: CardCall = {
	name: "codemode",
	args: { kind: "object", value: { code: "1" } },
	status: "done",
	session: "s",
};

describe("code mode's card", () => {
	it("says it ran a script, is running one, and counts them", () => {
		assert.equal(codemodeWords.describe!(CALL).label.verb.key, "ranScript");
		assert.equal(codemodeWords.running!({ ...CALL, status: "running" }).verb.key, "runningScript");
		const summary = codemodeWords.summary!(3);
		assert.deepEqual([summary.message.key, summary.message.params, summary.count], ["ranScripts", [3], 3]);
	});
});
