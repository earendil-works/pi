// The transcript's rows (`rows.ts`, pure; ERNDL-1267 test 5): every row kind from a fixture transcript; a turn's
// consecutive calls (and the thoughts between them) one activity row, opened into call rows; an append leaves every
// earlier row the same object; a page loaded before keeps every later row's object; the live tail keyed as its
// committed answer, kept while its rows stay the same; an input entry (`p4.harness.input`) a user row
// as `pi.user` is.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { INPUT_ENTRY } from "@earendil-works/p4/v1";
import type { EntryRecord, TranscriptItem } from "@earendil-works/p4/v1/web";
import { RowCache } from "../row-cache.ts";
import { answerKey, CallCache, committedRows, type Row, tailRows } from "../rows.ts";

let id = 0;
const entry = (kind: string, model?: object, data?: object): TranscriptItem => ({
	kind: "entry",
	entry: {
		id: ++id,
		conversationId: 1,
		kind,
		...(model ? { model: [model] } : {}),
		...(data ? { data } : {}),
	} as EntryRecord,
});
const user = (text: string) => entry("pi.user", { role: "user", content: text, timestamp: id });
const assistant = (content: object[], stopReason = "stop") =>
	entry("pi.assistant", { role: "assistant", content, stopReason, timestamp: 1000 + id });
const call = (callId: string, name = "bash") => ({ type: "toolCall", id: callId, name, arguments: { command: "ls" } });
const result = (callId: string) =>
	entry("pi.tool-result", {
		role: "toolResult",
		toolCallId: callId,
		toolName: "bash",
		content: [{ type: "text", text: "ok" }],
		isError: false,
	});

/** A fixture: a question, a note with two calls, a step of thinking with a third, the answer, markers, another kind. */
function fixture(): TranscriptItem[] {
	id = 0;
	return [
		{ kind: "earlier" },
		user("fix the build"),
		assistant([{ type: "text", text: "Looking." }, call("c1"), call("c2", "read")], "toolUse"),
		result("c1"),
		result("c2"),
		assistant([{ type: "thinking", thinking: "hmm" }, call("c3")], "toolUse"),
		result("c3"),
		assistant([{ type: "text", text: "Fixed." }]),
		entry("pi.system", { role: "system", content: "" }),
		entry("pi.compaction", undefined, { reason: "threshold" }),
		entry("pi.reset"),
		entry("chat.peer-message", undefined, { from: "Leo" }),
		assistant([{ type: "text", text: "partial" }], "aborted"),
	];
}

/** No standalone tools. */
const NONE: ReadonlySet<string> = new Set();

const kinds = (rows: readonly Row[]) => rows.map((row) => row.kind);

describe("committed rows", () => {
	it("draws an input entry as a user row, as Durable's own pi.user", () => {
		id = 0;
		const author = { kind: "person", person: "p1", name: "Ann" };
		const input = entry(
			INPUT_ENTRY,
			{ role: "user", content: [{ type: "text", text: "hi" }], timestamp: 1 },
			{ author },
		);
		const rows = committedRows([input, user("continue")], new Set(), new RowCache(), new CallCache(), NONE);
		assert.deepEqual(kinds(rows), ["edge", "user", "user"], "an input entry is a user row");
	});

	it("draws every row kind; a turn's calls are one activity row, opened into its steps", () => {
		const items = fixture();
		const cache = new RowCache<Row>();
		const calls = new CallCache();
		const rows = committedRows(items, new Set(), cache, calls, NONE);
		assert.deepEqual(kinds(rows), [
			"edge",
			"user",
			"answer",
			"activity",
			"answer",
			"marker",
			"marker",
			"entry",
			"answer",
			"marker",
		]);
		const activity = rows[3] as Extract<Row, { kind: "activity" }>;
		assert.deepEqual(
			activity.calls.map(({ toolCall, result }) => [toolCall, result !== undefined]),
			[
				["c1", true],
				["c2", true],
				["c3", true],
			],
		);
		assert.equal((rows[2] as Extract<Row, { kind: "answer" }>).final, false, "a note between steps");
		assert.equal((rows[4] as Extract<Row, { kind: "answer" }>).final, true);
		assert.deepEqual(
			rows.filter((row) => row.kind === "marker").map((row) => (row as Extract<Row, { kind: "marker" }>).marks),
			["compacted", "reset", "stopped"],
		);
		const opened = committedRows(items, new Set([activity.key]), cache, calls, NONE);
		assert.deepEqual(kinds(opened).slice(3, 8), ["activity", "call", "call", "thought", "call"]);
		assert.equal((rows[0] as Extract<Row, { kind: "edge" }>).more, true);
	});

	it("an append leaves every earlier row the same object; a page loaded before keeps every later row", () => {
		const items = fixture();
		const cache = new RowCache<Row>();
		const calls = new CallCache();
		const before = committedRows(items, new Set(), cache, calls, NONE);
		const after = committedRows([...items, user("thanks")], new Set(), cache, calls, NONE);
		assert.equal(after.length, before.length + 1);
		for (const [index, row] of before.entries()) assert.equal(after[index], row, `row ${row.key} kept`);
		const earlier = [{ kind: "earlier" } as const, user("an older one"), ...items.slice(1)];
		const paged = committedRows(earlier, new Set(), cache, calls, NONE);
		for (const row of before.slice(1)) assert.ok(paged.includes(row), `row ${row.key} kept after a page`);
	});

	it("a call's row changes when its result arrives, the others stay", () => {
		id = 0;
		const start: TranscriptItem[] = [user("go"), assistant([call("x1"), call("x2")], "toolUse"), result("x1")];
		const cache = new RowCache<Row>();
		const calls = new CallCache();
		const open = new Set(["act:x1"]);
		const first = committedRows(start, open, cache, calls, NONE);
		const next = committedRows([...start, result("x2")], open, cache, calls, NONE);
		assert.equal(next[1], first[1], "the user row");
		assert.notEqual(next[2], first[2], "the activity row (a result arrived)");
		assert.equal(next[3], first[3], "x1's call row");
		assert.notEqual(next[4], first[4], "x2's call row");
	});
});

describe("a result whose call isn't loaded", () => {
	// Astra, round 1 (must 7) and Opus S6: a result above the window's calls drew nothing.
	it("is a call of its own, replaced (not doubled) once a page brings its call", () => {
		id = 0;
		const earlier = assistant([call("o1")], "toolUse");
		const items: TranscriptItem[] = [{ kind: "earlier" }, result("o1"), user("thanks")];
		const cache = new RowCache<Row>();
		const calls = new CallCache();
		const rows = committedRows(items, new Set(["act:o1"]), cache, calls, NONE);
		assert.deepEqual(kinds(rows), ["edge", "activity", "call", "user"]);
		const orphan = rows[2] as Extract<Row, { kind: "call" }>;
		assert.deepEqual(
			[orphan.call.toolCall, orphan.call.name, orphan.call.result !== undefined],
			["o1", "bash", true],
		);
		const paged = committedRows([earlier, ...items.slice(1)], new Set(["act:o1"]), cache, calls, NONE);
		assert.deepEqual(kinds(paged), ["edge", "activity", "call", "user"]);
		assert.deepEqual((paged[2] as Extract<Row, { kind: "call" }>).call.args, { command: "ls" });
	});
});

describe("the live tail", () => {
	it("keys the streaming answer as its committed answer will be; the same rows keep the array", () => {
		const answer = { role: "assistant", content: [], timestamp: 5 } as never;
		const slices = {
			answer,
			busy: true,
			failure: undefined,
			compactions: undefined,
			queued: [{ id: 3, mode: "followUp" as const }],
			nested: new Map(),
		};
		const first = tailRows(slices, new Set(), NONE, []);
		assert.deepEqual(
			first.map((row) => row.key),
			[answerKey({ timestamp: 5 }), "q:3"],
		);
		assert.equal(tailRows({ ...slices }, new Set(), NONE, first), first);
		assert.deepEqual(
			tailRows(slices, new Set([answerKey({ timestamp: 5 })]), NONE, first).map((row) => row.key),
			["q:3"],
		);
		const failed = { taskId: 9, inputs: [], reason: "model_error" } as never;
		assert.deepEqual(
			tailRows({ ...slices, answer: undefined, busy: false, queued: [], failure: failed }, new Set(), NONE, []).map(
				(row) => row.kind,
			),
			["run-failed"],
		);
	});
});
