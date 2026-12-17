// The write card's result after the turn's answer (`coding-cards.tsx`, `madeFile`), on the real card: only for a write
// that is done (one that failed, never ran or has no result, as a stopped answer's or a faulted call's, stays a step),
// whatever its script did; a settled script's write by its subject's path, over the script's request, none for one listed without a
// subject; a call of the run by its arguments. The file's chip in a browser, no preview beside it: `plugins/files/test/pane.test.ts`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { JsonObject } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import type { CallStatus, ToolCall, ToolCard } from "@earendil-works/p4/v1/web/transcript";
import { CODING_CARDS } from "../coding-cards.tsx";

const write: ToolCard = CODING_CARDS.find((each) => each.tool === "write")!.card;

/** A write with `args`, ended `status`; with `subject` a settled script's call (`null`: its list kept none). */
function writeCall(args: JsonObject, status: CallStatus, subject?: JsonObject | null): ToolCall {
	return {
		name: "write",
		args: { kind: "object", value: args },
		status,
		session: ids.session("s"),
		toolCall: "c1",
		output: "",
		images: [],
		diagnostics: [],
		...(subject === undefined ? {} : { subject }),
	};
}

describe("the write card's result", () => {
	it("shows only a write that is done: never one that failed, never ran, or has no result", () => {
		const statuses: readonly CallStatus[] = [
			"done",
			"pending",
			"running",
			"parked",
			"error",
			"interrupted",
			"cancelled",
		];
		assert.deepEqual(
			statuses.map((status) => [status, write.hasResult!(writeCall({ path: "a.txt" }, status))]),
			[
				["done", "after"],
				// A call with no result is placed as pending: a stopped answer's write, a faulted call's.
				["pending", false],
				["running", false],
				["parked", false],
				["error", false],
				["interrupted", false],
				["cancelled", false],
			],
			"a result only when done",
		);
	});

	it("shows a settled script's successful write by its subject; an error or cancelled one, or one without a subject, none", () => {
		const args = { path: "requested.txt", content: "x" };
		assert.equal(write.hasResult!(writeCall(args, "done", { path: "actual.txt" })), "after", "a script's write");
		assert.equal(write.description!(writeCall(args, "done", { path: "actual.txt" })), "actual.txt");
		assert.equal(write.hasResult!(writeCall(args, "error", { path: "a.txt" })), false, "refused");
		assert.equal(write.hasResult!(writeCall({ path: "a.txt" }, "cancelled", null)), false, "never ran");
		assert.equal(write.hasResult!(writeCall(args, "done", null)), false, "listed before subjects existed");
	});
});
