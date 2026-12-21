// The code-mode bench's check of a script's result (`bench/plugins/cmbench/result.ts`), on tool results in Durable's
// format (a header item, then the output): a script that completed with the expected string as its whole output
// passes; a wrong value, a wrong value with the right prefix (`2,4,60` for `2,4,6`), output beside the value, a failed
// script and a completed header with an error flag fail. A unit test of the check, not a bench.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type ScriptResult, scriptGave } from "../plugins/cmbench/result.ts";

/** Durable's header of a script's result. */
const header = (status: "completed" | "failed") => ({
	type: "text",
	text: `Script ${status}\nWall time 0.0 seconds\nOutput:\n`,
});

/** A completed script's result, its output items `texts`. */
const completed = (...texts: string[]): ScriptResult => ({
	content: [header("completed"), ...texts.map((text) => ({ type: "text", text }))],
	isError: false,
});

describe("the code-mode bench's result check", () => {
	it("passes a completed script whose whole output is the expected value", () => {
		assert.equal(scriptGave(completed("2,4,6"), "2,4,6"), true);
	});

	it("fails a wrong value, the right prefix included, and output beside the value", () => {
		for (const result of [completed("wrong"), completed("2,4,60"), completed("x\n2,4,6"), completed()]) {
			assert.equal(scriptGave(result, "2,4,6"), false, JSON.stringify(result.content));
		}
	});

	it("fails a failed script, and a completed one flagged as an error", () => {
		const failed = {
			content: [header("failed"), { type: "text", text: "Script error:\nError: fixture failed\n\n2,4,6" }],
			isError: true,
		};
		assert.equal(scriptGave(failed, "2,4,6"), false);
		assert.equal(scriptGave({ ...failed, isError: false }, "2,4,6"), false);
		assert.equal(scriptGave({ ...completed("2,4,6"), isError: true }, "2,4,6"), false);
	});
});
