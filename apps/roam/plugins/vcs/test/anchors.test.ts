// Where threads show in a diff (`anchors.ts`): at their number when the text is still theirs, else where their lines
// stand together, else outdated; replies joined to their thread.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { epochOf, type FolderPath } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { placeThreads, threadsOf } from "../anchors.ts";
import type { Comment, CommentId } from "../contract.ts";
import { parsePatch } from "../patch.ts";

const PATCH = parsePatch(
	["@@ -1,4 +1,5 @@", " alpha", "-beta", "+beta two", "+gamma", " delta", " epsilon", ""].join("\n"),
);

/** A comment on `side` lines `line` to `endLine` quoting `quote`, answering `parent` (`""`: a thread's start). */
function comment(id: string, line: number, endLine: number, quote: string[], parent = "", side: "old" | "new" = "new") {
	const made: Comment = {
		comment: id as CommentId,
		parent,
		anchor: {
			machine: "m" as MachineId,
			root: "/repo" as FolderPath,
			path: "a.ts",
			side,
			line,
			endLine,
			quote,
			range: { from: "a", to: "b" },
		},
		body: id,
		author: { kind: "server" },
		authorName: "",
		at: epochOf(1),
		state: "open",
	};
	return made;
}

describe("threads placed in a diff", () => {
	it("shows a thread under its last line where its text is still there", () => {
		const placed = placeThreads(PATCH.rows, threadsOf([comment("a", 2, 3, ["beta two", "gamma"])]));
		// Rows: head 0, alpha 1, beta 2, beta two 3, gamma 4, delta 5, epsilon 6.
		assert.deepEqual([...placed.at.keys()], [4]);
		assert.equal(placed.outdated.length, 0);
	});

	it("finds lines that moved by their text", () => {
		const placed = placeThreads(PATCH.rows, threadsOf([comment("a", 40, 41, ["delta", "epsilon"])]));
		assert.deepEqual([...placed.at.keys()], [6]);
	});

	it("places a comment on the old side among the old lines", () => {
		const placed = placeThreads(PATCH.rows, threadsOf([comment("a", 2, 2, ["beta"], "", "old")]));
		assert.deepEqual([...placed.at.keys()], [2]);
	});

	it("calls a thread whose lines are gone outdated", () => {
		const placed = placeThreads(PATCH.rows, threadsOf([comment("a", 3, 3, ["zeta"])]));
		assert.equal(placed.at.size, 0);
		assert.equal(placed.outdated[0]?.start.comment, "a");
	});

	it("joins replies to their thread, oldest first", () => {
		const threads = threadsOf([
			comment("a", 1, 1, ["alpha"]),
			comment("b", 1, 1, [], "a"),
			comment("c", 1, 1, [], "a"),
		]);
		assert.equal(threads.length, 1);
		assert.deepEqual(
			threads[0]?.replies.map((reply) => reply.comment),
			["b", "c"],
		);
	});
});
