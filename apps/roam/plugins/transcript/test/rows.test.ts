// The transcript's rows (`rows.ts`, pure; ERNDL-1267 test 5): every row kind from a fixture transcript; a run of
// calls and every answer's thinking between two texts one activity row, keyed after the row before it, its steps never
// rows of their own; an answer of only thinking its run's, reported as its answer; an append leaves every earlier row the
// same object; a page loaded before keeps every later row's object; the live tail keyed as its committed rows (the
// answer, the run's line, a compaction's marker, which carries its task), kept while its rows stay the same; an input
// entry (`pi.harness.input`) a user row as `pi.user` is; results for the reader after the answer or in place; each
// detail level's rows.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { INPUT_ENTRY } from "@earendil-works/pi-roam/v1/harness";
import { ChatEntry } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { EntryRecord, TranscriptItem } from "@earendil-works/pi-roam/v1/web";
import { CODEMODE_TOOL, type Standalone } from "../cards.ts";
import type { NestedCall } from "../contract.web.ts";
import { RowIndex } from "../list/row-index.ts";
import { RowCache } from "../row-cache.ts";
import {
	afterKey,
	anchoredEntry,
	answerKey,
	CallCache,
	committedRows,
	goingIndex,
	goingRow,
	type ResultPlacement,
	type Row,
	type RunHeadRow,
	scrollAnchor,
	scrollAnchorAlias,
	type TailRow,
	tailRows,
	withRunHeads,
} from "../rows.ts";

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
const NONE: Standalone = new Map();

/** No call makes a result for the reader. */
const NO_RESULTS: ResultPlacement = { of: () => false, nested: () => [] };

const kinds = (rows: readonly Row[]) => rows.map((row) => row.kind);

function anchorsOf(rows: readonly Row[]): RowIndex {
	return new RowIndex(
		rows,
		(at) => scrollAnchor(rows[at]!),
		(at) => scrollAnchorAlias(rows[at]!),
	);
}

describe("committed rows", () => {
	it("keeps the same Question row as its issuing nested call pages into view at any detail", () => {
		const script = assistant([call("script", CODEMODE_TOOL)], "toolUse");
		const scriptResult = entry("pi.tool-result", {
			toolCallId: "script",
			details: {
				calls: [
					{ id: 1, name: "ask" },
					{ id: 2, name: "other" },
				],
			},
		});
		const later = assistant([call("separate")], "toolUse");
		const question = entry("pi.things.request", undefined, { request: "question", toolCall: "script/c1" });
		const cache = new RowCache<Row>();
		const calls = new CallCache();
		const tail = committedRows([later, question], cache, calls, NONE, NO_RESULTS, 2);
		assert.deepEqual(kinds(tail), ["edge", "activity", "entry"]);
		const card = tail.at(-1)!;
		const loaded = [script, scriptResult, later, question];
		const collapsed = committedRows(loaded, cache, calls, NONE, NO_RESULTS, 2);
		assert.deepEqual(kinds(collapsed), ["edge", "activity", "entry"]);
		assert.equal(collapsed.at(-1), card);
		const expanded = committedRows(loaded, cache, calls, NONE, NO_RESULTS, 4);
		assert.deepEqual(kinds(expanded), ["edge", "step", "entry", "step"]);
		assert.equal(expanded[2], card);
		assert.equal(expanded[1]?.kind === "step" && expanded[1].call.toolCall, "script");
	});

	it("keeps the cut at a compaction when its render key goes to the previous page's compaction", () => {
		const older = entry("pi.compaction");
		const between = user("Continue.");
		const reader = entry("pi.compaction");
		const rows = new RowCache<Row>();
		const calls = new CallCache();
		const before = committedRows([{ kind: "earlier" }, reader], rows, calls, NONE, NO_RESULTS, 2);
		const after = committedRows([older, between, reader], rows, calls, NONE, NO_RESULTS, 2);
		assert.equal(before[1]!.key, after[1]!.key, "both rendered right after the edge");
		const cut = scrollAnchor(before[1]!);
		assert.equal(scrollAnchor(after[3]!), cut, "the reader's marker, not the edge");
		assert.notEqual(scrollAnchor(after[1]!), cut);
		assert.equal(scrollAnchorAlias(before[1]!), before[1]!.key, "the running compaction's anchor");
	});

	it("keeps the cut at the reader's run when a later answer uses the same tool call id", () => {
		const earlier = user("First");
		const reader = assistant([call("call-1")], "toolUse");
		const rest = [reader, result("call-1"), user("Next"), assistant([call("call-1")], "toolUse"), result("call-1")];
		const rows = new RowCache<Row>();
		const calls = new CallCache();
		const layout = (items: TranscriptItem[]) => anchorsOf(committedRows(items, rows, calls, NONE, NO_RESULTS, 2));
		const before = layout([{ kind: "earlier" }, ...rest]);
		const cut = before.anchors[1]!;
		const after = layout([earlier, ...rest]);
		assert.equal(after.of(cut), 2, "the reader's run, not the last one with call-1");
		assert.equal(after.of(before.anchors[3]!), 4, "the other run keeps its own anchor");
		assert.equal(after.of("run:call-1"), undefined, "a saved place shared by both runs names neither");
		assert.equal(layout([earlier, reader]).of("run:call-1"), 2, "Back still finds an unambiguous old place");
	});

	it("keeps a committed answer's scroll anchor when an older answer has the same timestamp", () => {
		const answer = (text: string) =>
			entry("pi.assistant", {
				role: "assistant",
				timestamp: 700,
				stopReason: "stop",
				content: [{ type: "text", text }],
			});
		const older = answer("Older answer");
		const held = answer("Already visible answer");
		assert.ok(held.kind === "entry");
		const rows = new RowCache<Row>();
		const calls = new CallCache();
		const layout = (items: TranscriptItem[]) => anchorsOf(committedRows(items, rows, calls, NONE, NO_RESULTS, 1));
		const id = `entry:${held.entry.id}`;
		const streaming: TailRow = { kind: "streaming", key: answerKey({ timestamp: 700 }), alone: undefined };
		const saved = scrollAnchor(streaming);
		const afterCommit = layout([held]);
		assert.ok(afterCommit.of(id) !== undefined);
		assert.equal(afterCommit.of(saved), afterCommit.of(id), "the streaming anchor names the committed row");
		const afterPaging = layout([older, held]);
		assert.ok(afterPaging.of(id) !== undefined, "the committed anchor still resolves after paging");
		assert.equal(afterPaging.of(saved), undefined, "a shared timestamp cannot select either committed answer");
	});

	it("shows the exact answer's text when it would be grouped under Steps", () => {
		const note = assistant([{ type: "text", text: "Looking." }, call("seek")], "toolUse");
		assert.ok(note.kind === "entry");
		const items = [user("Check this"), note, result("seek"), assistant([{ type: "text", text: "Done." }])];
		const usual = committedRows(items, new RowCache(), new CallCache(), NONE, NO_RESULTS, 1);
		assert.ok(!usual.some((row) => row.kind === "answer" && row.entry.id === note.entry.id));
		const revealed = committedRows(items, new RowCache(), new CallCache(), NONE, NO_RESULTS, 1, note.entry.id);
		assert.ok(revealed.some((row) => row.kind === "answer" && row.entry.id === note.entry.id));
		assert.ok(revealed.some((row) => row.kind === "activity" && row.steps.some((step) => step.kind === "call")));
	});

	it("draws an input entry as a user row, as Durable's own pi.user", () => {
		id = 0;
		const author = { kind: "person", person: "p1", name: "Ann" };
		const input = entry(
			INPUT_ENTRY,
			{ role: "user", content: [{ type: "text", text: "hi" }], timestamp: 1 },
			{ author },
		);
		const rows = committedRows([input, user("continue")], new RowCache(), new CallCache(), NONE, NO_RESULTS, 2);
		assert.deepEqual(kinds(rows), ["edge", "user", "user"], "an input entry is a user row");
	});

	it("draws every row kind; a turn's calls are one activity row, its steps no rows of their own", () => {
		const items = fixture();
		const cache = new RowCache<Row>();
		const calls = new CallCache();
		const rows = committedRows(items, cache, calls, NONE, NO_RESULTS, 2);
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
			activity.steps.map((step) =>
				step.kind === "call" ? [step.call.toolCall, step.call.result !== undefined] : ["thought"],
			),
			[["c1", true], ["c2", true], ["thought"], ["c3", true]],
		);
		assert.equal(activity.key, `act:${rows[2]!.key}`, "keyed after the row before it");
		assert.equal((rows[2] as Extract<Row, { kind: "answer" }>).final, false, "a note between steps");
		assert.equal((rows[4] as Extract<Row, { kind: "answer" }>).final, true);
		assert.deepEqual(
			rows.filter((row) => row.kind === "marker").map((row) => (row as Extract<Row, { kind: "marker" }>).marks),
			["compacted", "reset", "stopped"],
		);
		assert.equal((rows[0] as Extract<Row, { kind: "edge" }>).more, true);
	});

	it("an append leaves every earlier row the same object; a page loaded before keeps every later row", () => {
		const items = fixture();
		const cache = new RowCache<Row>();
		const calls = new CallCache();
		const before = committedRows(items, cache, calls, NONE, NO_RESULTS, 2);
		const after = committedRows([...items, user("thanks")], cache, calls, NONE, NO_RESULTS, 2);
		assert.equal(after.length, before.length + 1);
		for (const [index, row] of before.entries()) assert.equal(after[index], row, `row ${row.key} kept`);
		const earlier = [{ kind: "earlier" } as const, user("an older one"), ...items.slice(1)];
		const paged = committedRows(earlier, cache, calls, NONE, NO_RESULTS, 2);
		for (const row of before.slice(1)) assert.ok(paged.includes(row), `row ${row.key} kept after a page`);
	});

	it("a run's row changes when a result arrives, its other calls stay the same objects", () => {
		id = 0;
		const start: TranscriptItem[] = [user("go"), assistant([call("x1"), call("x2")], "toolUse"), result("x1")];
		const cache = new RowCache<Row>();
		const calls = new CallCache();
		const first = committedRows(start, cache, calls, NONE, NO_RESULTS, 2);
		const next = committedRows([...start, result("x2")], cache, calls, NONE, NO_RESULTS, 2);
		assert.equal(next[1], first[1], "the user row");
		assert.notEqual(next[2], first[2], "the activity row (a result arrived)");
		const callsOf = (row: Row | undefined) =>
			(row as Extract<Row, { kind: "activity" }>).steps.map((step) => (step.kind === "call" ? step.call : step));
		assert.equal(callsOf(next[2])[0], callsOf(first[2])[0], "x1's call");
		assert.notEqual(callsOf(next[2])[1], callsOf(first[2])[1], "x2's call");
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
		const rows = committedRows(items, cache, calls, NONE, NO_RESULTS, 2);
		assert.deepEqual(kinds(rows), ["edge", "activity", "user"]);
		const callOf = (row: Row | undefined) => {
			const step = (row as Extract<Row, { kind: "activity" }>).steps[0]!;
			assert.equal(step.kind, "call");
			return step.call;
		};
		const orphan = callOf(rows[1]);
		assert.deepEqual([orphan.toolCall, orphan.name, orphan.result !== undefined], ["o1", "bash", true]);
		const paged = committedRows([earlier, ...items.slice(1)], cache, calls, NONE, NO_RESULTS, 2);
		assert.deepEqual(kinds(paged), ["edge", "activity", "user"]);
		assert.deepEqual(callOf(paged[1]).args, { command: "ls" });
		assert.equal(anchorsOf(paged).of(scrollAnchor(rows[1]!)), 1, "the anchor of the result alone finds its call");
	});
});

describe("standalone tools' calls", () => {
	const OPEN = "pi__things__workspace__open";
	const SHOWN: Standalone = new Map([[OPEN, true]]);
	const anna = { kind: "person", person: "p1", name: "Anna" };
	const input = (author: object) =>
		entry(INPUT_ENTRY, { role: "user", content: [{ type: "text", text: "go" }], timestamp: id }, { author });
	const script = (callId: string, calls: readonly object[]) =>
		entry("pi.tool-result", {
			role: "toolResult",
			toolCallId: callId,
			toolName: "codemode",
			content: [{ type: "text", text: "ok" }],
			details: { calls },
			isError: false,
		});
	const listed = (n: number, name: string) => ({ id: n, name, args: "{}", status: "ok" });

	it("puts a settled script's calls of one right after the script, ending its activity", () => {
		id = 0;
		const items: TranscriptItem[] = [
			input(anna),
			assistant([call("s1", "codemode"), call("c2")], "toolUse"),
			script("s1", [listed(1, "bash"), listed(2, OPEN)]),
			result("c2"),
			assistant([call("c3")], "toolUse"),
			result("c3"),
		];
		const rows = committedRows(items, new RowCache(), new CallCache(), SHOWN, NO_RESULTS, 2);
		assert.deepEqual(
			rows.map((row) => row.key),
			["edge", "e:1", "act:e:1", "n:s1/c2", "act:n:s1/c2"],
		);
		const nested = rows[3] as Extract<Row, { kind: "nested" }>;
		assert.deepEqual([nested.call.toolCall, nested.toolCall], ["s1", "s1/c2"]);
		// Without the tool standalone: one activity, as before.
		assert.deepEqual(kinds(committedRows(items, new RowCache(), new CallCache(), NONE, NO_RESULTS, 2)), [
			"edge",
			"user",
			"activity",
		]);
	});

	it("gives a top-level call of one a row of its own outside the activity", () => {
		id = 0;
		const items: TranscriptItem[] = [
			input(anna),
			assistant([call("c1"), call("o1", OPEN), call("c2")], "toolUse"),
			result("c1"),
			result("o1"),
			result("c2"),
		];
		assert.deepEqual(
			committedRows(items, new RowCache(), new CallCache(), SHOWN, NO_RESULTS, 2).map((row) => row.key),
			["edge", "e:1", "act:e:1", "c:o1", "act:c:o1"],
		);
	});

	it("shows a running script's calls of one in the live tail, keyed as their settled rows", () => {
		const slices = {
			answer: undefined,
			busy: true,
			failure: undefined,
			compactions: undefined,
			queued: [],
			nested: new Map([
				[
					"s1",
					[
						{ callId: "s1/c1", name: "bash", parentCallId: "s1" },
						{ callId: "s1/c2", name: OPEN, parentCallId: "s1" },
					] as never,
				],
			]),
		};
		assert.deepEqual(
			tailRows(slices, new Set(), RAN, SHOWN, 2, []).map((row) => row.key),
			["n:s1/c2"],
		);
		assert.deepEqual(tailRows(slices, new Set(["n:s1/c2"]), RAN, SHOWN, 2, []), []);
		assert.deepEqual(tailRows(slices, new Set(), RAN, NONE, 2, []), []);
	});
});

describe("the live tail", () => {
	const slices = (answer: object | undefined, more: object = {}) => ({
		answer: answer as never,
		busy: true,
		failure: undefined,
		compactions: undefined,
		queued: [],
		nested: new Map(),
		...more,
	});
	const keys = (rows: readonly { readonly key: string }[]) => rows.map((row) => row.key);
	const streaming = (content: object[], timestamp = 5) => ({ role: "assistant", content, timestamp });

	it("keys the streaming answer as its committed answer will be; the same rows keep the array", () => {
		const answer = streaming([{ type: "text", text: "Hi" }]);
		const queued = { queued: [{ id: 3, mode: "followUp" as const }] };
		const first = tailRows(slices(answer, queued), new Set(), ASKED, NONE, 2, []);
		assert.deepEqual(
			keys(first),
			[answerKey({ timestamp: 5 }), "q:3"],
			"an answer that begins with words has no line",
		);
		assert.equal(tailRows(slices(answer, queued), new Set(), ASKED, NONE, 2, first), first);
		assert.deepEqual(
			keys(tailRows(slices(answer, queued), new Set([answerKey({ timestamp: 5 })]), ASKED, NONE, 2, first)),
			["q:3"],
		);
		const failed = { taskId: 9, inputs: [], reason: "model_error" } as never;
		assert.deepEqual(
			tailRows(slices(undefined, { busy: false, failure: failed }), new Set(), ASKED, NONE, 2, []).map(
				(row) => row.kind,
			),
			["run-failed"],
		);
	});

	it("keeps every other queued row's object when one is taken back", () => {
		const queued = Array.from({ length: 20 }, (_, id) => ({ id, mode: "followUp" as const }));
		const first = tailRows(slices(undefined, { busy: false, queued }), new Set(), ASKED, NONE, 2, []);
		const next = tailRows(
			slices(undefined, { busy: false, queued: queued.slice(0, -1) }),
			new Set(),
			ASKED,
			NONE,
			2,
			first,
		);
		assert.equal(next.length, 19);
		assert.ok(
			next.every((row, at) => row === first[at]),
			"each row the same object: its memo row renders not",
		);
	});

	it("stands for the run with a line keyed as its activity will be, until a committed activity does", () => {
		const line = afterKey("act", ASKED.key);
		assert.deepEqual(
			keys(tailRows(slices(undefined), new Set(), ASKED, NONE, 2, [])),
			[line],
			"before the first token",
		);
		// A thought is the line's: the answer's row comes with its first words.
		const thinking = streaming([{ type: "thinking", thinking: "hmm" }]);
		assert.deepEqual(keys(tailRows(slices(thinking), new Set(), ASKED, NONE, 2, [])), [line]);
		assert.deepEqual(keys(tailRows(slices(thinking), new Set(), RAN, NONE, 2, [])), []);
		assert.deepEqual(keys(tailRows(slices(undefined, { busy: false }), new Set(), ASKED, NONE, 2, [])), [], "idle");
		// A final answer or a stop ends the run, also in the frame before the busy slice says so.
		for (const last of [FINAL, STOPPED])
			assert.deepEqual(keys(tailRows(slices(undefined), new Set(), last, NONE, 2, [])), [], last.key);
	});

	it("draws the streaming answer once its words show; until then the run's line stands for the run", () => {
		const line = afterKey("act", ASKED.key);
		const key = answerKey({ timestamp: 5 });
		const tail = (text: string, previous: readonly TailRow[] = []) =>
			tailRows(slices(streaming([{ type: "text", text }])), new Set(), ASKED, NONE, 2, previous);
		for (const held of ["```", "```ty", "```typescript", "| a | b |", "<details>", "<table><tr><td>", "<!-- a note"])
			assert.deepEqual(keys(tail(held)), [line], `held back: ${JSON.stringify(held)}`);
		assert.deepEqual(keys(tail("```ts\nconst a = 1;")), [key], "a line of code");
		const drawn = tail("Here");
		assert.deepEqual(keys(drawn), [key], "words");
		// A held delimiter must not remove a row that was already visible.
		assert.deepEqual(keys(tail("```", drawn)), [key]);
	});

	it("puts a streaming answer's calls after its words on a line of their own, keyed after the answer", () => {
		const note = streaming([
			{ type: "text", text: "Looking." },
			{ type: "toolCall", id: "c9", name: "bash", arguments: {} },
		]);
		const rows = tailRows(slices(note), new Set(), ASKED, NONE, 2, []);
		assert.deepEqual(keys(rows), [answerKey({ timestamp: 5 }), afterKey("act", answerKey({ timestamp: 5 }))]);
		assert.equal((rows[1] as Extract<TailRow, { kind: "working" }>).after, true);
	});

	it("keys a compaction running as its marker will be, none once that marker is committed", () => {
		const compactions = { compactions: [{ taskId: 4 }], busy: false };
		const rows = tailRows(slices(undefined, compactions), new Set(), FINAL, NONE, 2, []);
		assert.deepEqual(keys(rows), [afterKey("cmp", FINAL.key)]);
		// The entry is committed a frame before the live slices let go of its compaction.
		const compacted = committedRows(
			[assistant([{ type: "text", text: "Done." }]), entry("pi.compaction", undefined, { reason: "threshold" })],
			new RowCache(),
			new CallCache(),
			NONE,
			NO_RESULTS,
			2,
		);
		assert.equal(compacted.at(-1)!.key, afterKey("cmp", compacted.at(-2)!.key));
		assert.deepEqual(tailRows(slices(undefined, compactions), new Set(), compacted.at(-1)!, NONE, 2, []), []);
	});

	it("a compaction running carries its task, which its Cancel names: another task under the same key is a new row", () => {
		const running = (taskId: number) => slices(undefined, { compactions: [{ taskId }], busy: false });
		const tasks = (rows: readonly TailRow[]) => rows.map((row) => (row.kind === "compacting" ? row.task : undefined));
		const first = tailRows(running(4), new Set(), FINAL, NONE, 2, []);
		assert.deepEqual(tasks(first), [4]);
		assert.equal(tailRows(running(4), new Set(), FINAL, NONE, 2, first), first, "the same task: kept");
		const next = tailRows(running(5), new Set(), FINAL, NONE, 2, first);
		assert.deepEqual(keys(next), keys(first));
		assert.deepEqual(tasks(next), [5]);
	});
});

describe("an answer's thinking", () => {
	it("is its run's: a thought before its words, one line with the calls around it", () => {
		id = 0;
		const rows = committedRows(
			[
				user("go"),
				assistant([{ type: "thinking", thinking: "first" }, call("c1")], "toolUse"),
				result("c1"),
				assistant([
					{ type: "thinking", thinking: "then" },
					{ type: "text", text: "Done." },
				]),
			],
			new RowCache(),
			new CallCache(),
			NONE,
			NO_RESULTS,
			2,
		);
		assert.deepEqual(kinds(rows), ["edge", "user", "activity", "answer"]);
		const run = rows[2] as Extract<Row, { kind: "activity" }>;
		assert.deepEqual(
			run.steps.map((step) => step.kind),
			["thought", "call", "thought"],
		);
		assert.equal(run.answeredAt, undefined);
	});

	it("alone in a final answer is a run of its own, reported shown at the answer's time", () => {
		id = 0;
		const thought = assistant([{ type: "thinking", thinking: "nothing to say" }]);
		const rows = committedRows([user("go"), thought], new RowCache(), new CallCache(), NONE, NO_RESULTS, 2);
		assert.deepEqual(kinds(rows), ["edge", "user", "activity"]);
		const run = rows[2] as Extract<Row, { kind: "activity" }>;
		assert.equal(
			run.answeredAt,
			((thought as Extract<TranscriptItem, { kind: "entry" }>).entry.model?.[0] as { timestamp: number }).timestamp,
		);
	});
});

/** A settled script's call `toolCall` of `write`, as `resultPlacement` builds it. */
const written = (toolCall: string): NestedCall => ({
	name: "write",
	args: { kind: "cut", text: "{…" },
	status: "done",
	session: ids.session("s"),
	toolCall,
	depth: 1,
	subject: { path: "a.txt" },
});

describe("results for the reader", () => {
	/** `c1`'s and `c3`'s results show: the rest none. */
	const placed: ResultPlacement = {
		of: (call) => call.toolCall === "c1" || call.toolCall === "c3",
		nested: () => [],
	};

	it("shows nothing after the answer: a turn ends with its answer", () => {
		id = 0;
		const items = [
			user("go"),
			assistant([call("c2")], "toolUse"),
			result("c2"),
			assistant([{ type: "text", text: "Done." }]),
		];
		assert.deepEqual(kinds(committedRows(items, new RowCache(), new CallCache(), NONE, placed, 2)), [
			"edge",
			"user",
			"activity",
			"answer",
		]);
	});

	it("puts a settled script's calls' results at the script's place, in its calls' order", () => {
		id = 0;
		const items = [
			user("go"),
			assistant([call("s1", "codemode")], "toolUse"),
			result("s1"),
			assistant([{ type: "text", text: "Done." }]),
		];
		const scripted = (listed: readonly string[]): ResultPlacement => ({
			of: () => false,
			nested: (each) => (each.name === "codemode" ? listed.map((at) => written(`${each.toolCall}/${at}`)) : []),
		});
		const cache = new RowCache<Row>();
		const calls = new CallCache();
		const rows = committedRows(items, cache, calls, NONE, scripted(["c1", "c2"]), 2);
		assert.deepEqual(kinds(rows), ["edge", "user", "activity", "results", "answer"]);
		const results = rows[3] as Extract<Row, { kind: "results" }>;
		assert.deepEqual(
			results.results.map((each) =>
				each.kind === "call" ? each.call.toolCall : `${each.nested.toolCall} ${each.nested.name}`,
			),
			["s1/c1 write", "s1/c2 write"],
			"a script's calls at its place, in order",
		);
		assert.equal(committedRows(items, cache, calls, NONE, scripted(["c1", "c2"]), 2)[3], results, "kept");
		const other = committedRows(items, cache, calls, NONE, scripted(["c1", "c3"]), 2)[3];
		assert.notEqual(other, results, "another script's call: another row");
	});

	it("puts a script's calls' results at its place also when the script runs as a step of its own (detail 4)", () => {
		id = 0;
		const items = [
			user("go"),
			assistant([call("s1", "codemode")], "toolUse"),
			result("s1"),
			assistant([{ type: "text", text: "Done." }]),
		];
		const placement: ResultPlacement = {
			of: () => false,
			nested: (each) => (each.name === "codemode" ? [written("s1/c1")] : []),
		};
		const rows = committedRows(items, new RowCache(), new CallCache(), NONE, placement, 4);
		assert.deepEqual(kinds(rows), ["edge", "user", "step", "results", "answer"]);
	});

	it("asks no script's calls of a call known only by its result", () => {
		id = 0;
		const asked: string[] = [];
		const placement: ResultPlacement = {
			of: () => false,
			nested: (each) => {
				asked.push(each.toolCall);
				return [];
			},
		};
		committedRows([result("s0"), user("go")], new RowCache(), new CallCache(), NONE, placement, 2);
		assert.deepEqual(asked, []);
	});

	it("puts a result right after its call, splitting the run's line around it", () => {
		id = 0;
		const items = [
			user("go"),
			assistant([call("c2"), call("c3"), call("c4")], "toolUse"),
			result("c2"),
			result("c3"),
			result("c4"),
			assistant([{ type: "text", text: "Done." }]),
		];
		const rows = committedRows(items, new RowCache(), new CallCache(), NONE, placed, 2);
		assert.deepEqual(kinds(rows), ["edge", "user", "activity", "results", "activity", "answer"]);
		assert.equal(rows[3]!.key, "r:c3");
		assert.equal(rows[4]!.key, afterKey("act", "r:c3"));
	});

	it("shows a running call's result in place at once, the line before it going on until the call is over", () => {
		id = 0;
		const items = [user("go"), assistant([call("c2"), call("c3")], "toolUse"), result("c2")];
		const rows = committedRows(items, new RowCache(), new CallCache(), NONE, placed, 2);
		assert.deepEqual(kinds(rows), ["edge", "user", "activity", "results"]);
		assert.equal(goingIndex(rows), 2, "the line before the running call's result");
		const slices = {
			answer: undefined,
			busy: true,
			failure: undefined,
			compactions: undefined,
			queued: [],
			nested: new Map(),
		};
		assert.deepEqual(tailRows(slices, new Set(), rows.at(-1)!, NONE, 2, []), [], "no line waits after it");
		const over = committedRows([...items, result("c3")], new RowCache(), new CallCache(), NONE, placed, 2);
		assert.equal(goingIndex(over), over.length - 1, "once it is over, the line after it waits");
		assert.deepEqual(
			tailRows(slices, new Set(), over.at(-1)!, NONE, 2, []).map((row) => row.kind),
			["working"],
		);
	});
});

describe("detail levels", () => {
	/** A turn: a note with a call, thinking with a call, the answer; both calls' results show, each in place. */
	function turn(): TranscriptItem[] {
		id = 0;
		return [
			user("go"),
			assistant([{ type: "text", text: "Looking." }, call("c1")], "toolUse"),
			result("c1"),
			assistant([{ type: "thinking", thinking: "hmm" }, call("c3")], "toolUse"),
			result("c3"),
			assistant([{ type: "text", text: "Done." }]),
		];
	}
	const placed: ResultPlacement = {
		of: (call) => call.toolCall === "c1" || call.toolCall === "c3",
		nested: () => [],
	};
	const stepKinds = (row: Row | undefined) =>
		row?.kind === "activity" ? row.steps.map((step) => step.kind) : undefined;

	it("1: the turn's notes, thinking and calls on its run, split by each result in place", () => {
		const rows = committedRows(turn(), new RowCache(), new CallCache(), NONE, placed, 1);
		assert.deepEqual(kinds(rows), ["edge", "user", "activity", "results", "activity", "results", "answer"]);
		assert.deepEqual(stepKinds(rows[2]), ["note", "call"]);
		assert.deepEqual(stepKinds(rows[4]), ["thought", "call"]);
	});

	it("2: the note an answer row, thinking and calls on lines between", () => {
		const rows = committedRows(turn(), new RowCache(), new CallCache(), NONE, placed, 2);
		assert.deepEqual(kinds(rows), ["edge", "user", "answer", "activity", "results", "activity", "results", "answer"]);
		assert.deepEqual(stepKinds(rows[3]), ["call"]);
		assert.deepEqual(stepKinds(rows[5]), ["thought", "call"]);
	});

	it("3: thinking a closed row of its own, only calls on lines", () => {
		const rows = committedRows(turn(), new RowCache(), new CallCache(), NONE, placed, 3);
		assert.deepEqual(kinds(rows), [
			"edge",
			"user",
			"answer",
			"activity",
			"results",
			"thought",
			"activity",
			"results",
			"answer",
		]);
		assert.deepEqual(stepKinds(rows[3]), ["call"]);
		assert.equal((rows[5] as Extract<Row, { kind: "thought" }>).open, false);
	});

	it("4: thinking open, each call a row of its own, no lines", () => {
		const rows = committedRows(turn(), new RowCache(), new CallCache(), NONE, placed, 4);
		assert.deepEqual(kinds(rows), [
			"edge",
			"user",
			"answer",
			"step",
			"results",
			"thought",
			"step",
			"results",
			"answer",
		]);
		assert.equal((rows[5] as Extract<Row, { kind: "thought" }>).open, true);
		assert.deepEqual(
			rows.map((row) => row.key).filter((key) => key.startsWith("s:")),
			["s:c1", "s:c3"],
		);
	});

	it("reports an answer of only thinking shown from its thought's row at 3 and 4", () => {
		id = 0;
		const items = [user("go"), assistant([{ type: "thinking", thinking: "done thinking" }])];
		const rows = committedRows(items, new RowCache(), new CallCache(), NONE, NO_RESULTS, 3);
		const thought = rows.at(-1) as Extract<Row, { kind: "thought" }>;
		assert.equal(thought.kind, "thought");
		assert.notEqual(thought.answeredAt, undefined);
	});

	it("1: the answer being written has no row of its own and the run's line goes on through it", () => {
		id = 0;
		const asked = committedRows([user("go")], new RowCache(), new CallCache(), NONE, NO_RESULTS, 1).at(-1)!;
		const slices = {
			answer: {
				role: "assistant",
				content: [{ type: "text", text: "Maybe" }],
				timestamp: 5,
			} as unknown as NonNullable<Parameters<typeof tailRows>[0]["answer"]>,
			busy: true,
			failure: undefined,
			compactions: undefined,
			queued: [],
			nested: new Map(),
		};
		const rows = tailRows(slices, new Set(), asked, NONE, 1, []);
		assert.deepEqual(
			rows.map((row) => [row.kind, row.kind === "working" ? row.state : undefined]),
			[["working", "going"]],
		);
	});
});

describe("a run going on", () => {
	it("is the last row, the run's line while the agent works: no second line in the tail", () => {
		id = 0;
		const going = [user("go"), assistant([call("c1")], "toolUse"), result("c1")];
		const rows = committedRows(going, new RowCache(), new CallCache(), NONE, NO_RESULTS, 2);
		const last = rows.at(-1)!;
		assert.equal(last.kind, "activity");
		assert.equal((goingRow(last, true, false) as Extract<Row, { kind: "activity" }>).state, "going");
		const slices = {
			answer: undefined,
			busy: true,
			failure: undefined,
			compactions: undefined,
			queued: [],
			nested: new Map(),
		};
		assert.deepEqual(tailRows(slices, new Set(rows.map((row) => row.key)), last, NONE, 2, []), []);
	});
});

describe("a run's line while the agent works", () => {
	const run = (answeredAt: number | undefined) =>
		({ kind: "activity", key: "act:e:1", steps: [], answeredAt, state: "settled" }) as unknown as Row;
	const stateOf = (row: Row) => (row as Extract<Row, { kind: "activity" }>).state;

	it("goes on until the streaming answer has words, which end it", () => {
		assert.equal(stateOf(goingRow(run(undefined), true, false)), "going");
		assert.equal(stateOf(goingRow(run(undefined), true, true)), "answered");
		const idle = run(undefined);
		assert.equal(goingRow(idle, false, false), idle, "idle: the committed row itself");
	});

	it("stays settled after an answer of only thinking, also when the next run is busy first", () => {
		assert.equal(stateOf(goingRow(run(5), true, false)), "settled");
		assert.deepEqual(
			tailRows(
				{
					answer: undefined,
					busy: true,
					failure: undefined,
					compactions: undefined,
					queued: [],
					nested: new Map(),
				},
				new Set(),
				run(5),
				NONE,
				2,
				[],
			),
			[],
			"no line of its own either",
		);
	});

	it("stands quiet with the streaming thought once the answer has words, as a line of its own too", () => {
		const answer = {
			role: "assistant",
			content: [
				{ type: "thinking", thinking: "hmm" },
				{ type: "text", text: "Done." },
			],
			timestamp: 5,
		} as never;
		const slices = { answer, busy: true, failure: undefined, compactions: undefined, queued: [], nested: new Map() };
		const line = tailRows(slices, new Set(), ASKED, NONE, 2, [])[0] as Extract<TailRow, { kind: "working" }>;
		assert.equal(line.state, "answered");
	});
});

// Max's Ticker spec, "An answer in its place": the answer of a turn with nothing else stands where its line waited.
describe("an answer in its place", () => {
	const slices = (content: object[]) => ({
		answer: { role: "assistant", content, timestamp: 5 } as never,
		busy: true,
		failure: undefined,
		compactions: undefined,
		queued: [],
		nested: new Map(),
	});
	const streamingOf = (rows: readonly TailRow[]) =>
		rows.find((row): row is Extract<TailRow, { kind: "streaming" }> => row.kind === "streaming");

	it("streams where the run's line waited, its key, when its words come with no thinking before them", () => {
		const line = afterKey("act", ASKED.key);
		const alone = tailRows(slices([{ type: "text", text: "Hi" }]), new Set(), ASKED, NONE, 2, []);
		assert.deepEqual(
			alone.map((row) => row.kind),
			["streaming"],
		);
		assert.equal(streamingOf(alone)?.alone, line);
		const thought = [
			{ type: "thinking", thinking: "hmm" },
			{ type: "text", text: "Hi" },
		];
		assert.equal(
			streamingOf(tailRows(slices(thought), new Set(), ASKED, NONE, 2, []))?.alone,
			undefined,
			"after a line",
		);
		assert.equal(
			streamingOf(tailRows(slices([{ type: "text", text: "Hi" }]), new Set(), RAN, NONE, 2, []))?.alone,
			undefined,
			"after a run",
		);
		// The same rows keep the array only while the answer stands in the same place.
		const working = tailRows(slices([]), new Set(), ASKED, NONE, 2, []);
		assert.notEqual(tailRows(slices([{ type: "text", text: "Hi" }]), new Set(), ASKED, NONE, 2, working), working);
	});

	it("keeps that place committed: an answer right after the input, none after its run or the loaded entries' edge", () => {
		const rows = committedRows(
			[
				user("plain"),
				assistant([{ type: "text", text: "Just this." }]),
				user("think first"),
				assistant([
					{ type: "thinking", thinking: "hmm" },
					{ type: "text", text: "After a thought." },
				]),
			],
			new RowCache(),
			new CallCache(),
			NONE,
			NO_RESULTS,
			2,
		);
		const answers = rows.filter((row): row is Extract<Row, { kind: "answer" }> => row.kind === "answer");
		assert.equal(answers[0]!.alone, afterKey("act", rows[1]!.key), "the key of the line it took the place of");
		assert.equal(answers[1]!.alone, undefined, "after its run's line");
		const windowed = committedRows(
			[{ kind: "earlier" }, assistant([{ type: "text", text: "Its turn is above." }])],
			new RowCache(),
			new CallCache(),
			NONE,
			NO_RESULTS,
			2,
		);
		assert.equal((windowed[1] as Extract<Row, { kind: "answer" }>).alone, undefined, "the edge");
	});
});

describe("the heads of runs", () => {
	/** The rows with their heads, by kind, a head by what it follows; no two rows share a key. */
	const headsOf = (items: readonly TranscriptItem[], tail: readonly TailRow[] = []) => {
		const rows = withRunHeads(
			[...committedRows(items, new RowCache(), new CallCache(), NONE, NO_RESULTS, 2), ...tail],
			new RowCache(),
		);
		assert.equal(new Set(rows.map((row) => row.key)).size, rows.length, "each row a key of its own");
		return rows.map((row) => (row.kind === "run-head" ? `run after ${row.after}` : row.kind));
	};

	it("has a row above each run's first own row, not above its later texts", () => {
		id = 0;
		const items = [
			user("one"),
			assistant([{ type: "text", text: "Looking." }, call("c1")], "toolUse"),
			result("c1"),
			assistant([{ type: "text", text: "Done." }]),
			user("two"),
			assistant([{ type: "thinking", thinking: "hmm" }, call("c2")], "toolUse"),
			result("c2"),
			entry("pi.compaction", undefined, { reason: "threshold" }),
			assistant([{ type: "text", text: "Done too." }]),
		];
		assert.deepEqual(headsOf(items), [
			"edge",
			"user",
			"run after 1",
			"answer",
			"activity",
			"answer",
			"user",
			"run after 5",
			"activity",
			"marker",
			"answer",
		]);
	});

	it("follows a drawn input, and no other plugin's entry", () => {
		id = 0;
		const done = assistant([{ type: "text", text: "Done." }]);
		const drawn = entry("news", undefined, { harness: "drawn", author: { kind: "plugin", name: "News" }, drawn: {} });
		const next = assistant([{ type: "text", text: "Seen." }, call("c1")], "toolUse");
		const card = entry("card", undefined, {});
		const last = assistant([{ type: "text", text: "And done." }]);
		assert.deepEqual(headsOf([done, drawn, next, card, last]), [
			"edge",
			"run after undefined",
			"answer",
			"entry",
			"run after 2",
			"answer",
			"activity",
			"entry",
			"answer",
		]);
	});

	it("keeps a cut-off answer and what goes on after it in one run", () => {
		id = 0;
		const asked = user("one");
		const cut = assistant([{ type: "text", text: "partial" }], "aborted");
		const on = assistant([{ type: "text", text: "Done." }]);
		assert.deepEqual(headsOf([asked, cut, on]), ["edge", "user", "run after 1", "answer", "marker", "answer"]);
		const failed = assistant([], "error");
		assert.deepEqual(headsOf([asked, failed]), ["edge", "user", "run after 1", "failed"]);
	});

	it("has none for a run whose start isn't loaded", () => {
		id = 0;
		const rest = assistant([{ type: "text", text: "Its start is above." }]);
		assert.deepEqual(headsOf([{ kind: "earlier" }, rest]), ["edge", "answer"]);
	});

	it("keeps its row and key from the live tail to the committed run", () => {
		id = 0;
		const cache = new RowCache<RunHeadRow>();
		const asked = user("one");
		const rowsOf = (items: readonly TranscriptItem[]) =>
			committedRows(items, new RowCache(), new CallCache(), NONE, NO_RESULTS, 2);
		const working = { kind: "working", key: "act:e:1", after: false, state: "going" } as const;
		const live = withRunHeads([...rowsOf([asked]), working], cache)[2];
		const committed = withRunHeads(rowsOf([asked, assistant([{ type: "text", text: "Done." }])]), cache)[2];
		assert.equal(live?.key, "head:1");
		assert.equal(committed, live);
	});

	it("begins no run after an answer of only thinking while its run's end is still on its way, at 3 and 4", () => {
		id = 0;
		const items = [user("one"), assistant([{ type: "thinking", thinking: "hmm" }])];
		for (const detail of [3, 4] as const) {
			const rows = committedRows(items, new RowCache(), new CallCache(), NONE, NO_RESULTS, detail);
			const slices = {
				answer: undefined,
				busy: true,
				failure: undefined,
				compactions: undefined,
				queued: [],
				nested: new Map(),
			};
			const tail = tailRows(slices, new Set(rows.map((row) => row.key)), rows.at(-1)!, NONE, detail, []);
			assert.deepEqual(
				withRunHeads([...rows, ...tail], new RowCache()).map((row) => row.kind),
				["edge", "user", "run-head", "thought"],
			);
		}
	});

	it("keeps its key as earlier history loads above it, after an answer of only thinking too", () => {
		id = 0;
		const [asked, thought, more] = [
			user("one"),
			assistant([{ type: "thinking", thinking: "hmm" }]),
			assistant([{ type: "text", text: "Done." }]),
		];
		const headKey = (items: readonly TranscriptItem[]) =>
			withRunHeads(committedRows(items, new RowCache(), new CallCache(), NONE, NO_RESULTS, 2), new RowCache())
				.filter((row) => row.kind === "run-head")
				.at(-1)?.key;
		assert.equal(headKey([{ kind: "earlier" }, thought, more]), "head:2");
		assert.equal(headKey([asked, thought, more]), "head:2");
	});

	it("goes on over a message people say to each other while the agent works", () => {
		id = 0;
		const items = [
			user("one"),
			assistant([call("c1")], "toolUse"),
			result("c1"),
			entry(ChatEntry.kind, undefined, {}),
			assistant([{ type: "text", text: "Done." }]),
		];
		assert.deepEqual(headsOf(items), ["edge", "user", "run after 1", "activity", "user", "answer"]);
	});

	it("is put back on Back by the entry it follows, loaded around it", () => {
		id = 0;
		const asked = [user("one"), assistant([{ type: "text", text: "Done." }])];
		const rows = withRunHeads(
			committedRows(asked, new RowCache(), new CallCache(), NONE, NO_RESULTS, 2),
			new RowCache(),
		);
		const head = rows.find((row) => row.kind === "run-head")!;
		assert.equal(anchoredEntry(scrollAnchor(head)), 1);
		assert.equal(anchoredEntry("head:start"), undefined);
	});
});

/** Committed rows a tail follows: a person's input, a run's line, a final answer, a stop. */
const ASKED = { kind: "user", key: "e:1", entry: {} } as Row;
const RAN = {
	kind: "activity",
	key: "act:e:1",
	steps: [],
	answeredAt: undefined,
	state: "settled",
} as Row;
const FINAL = { kind: "answer", key: "a:3", entry: { model: [{ timestamp: 3 }] }, final: true } as unknown as Row;
const STOPPED = {
	kind: "marker",
	key: "stop:4",
	entry: { model: [{ timestamp: 4 }] },
	marks: "stopped",
} as unknown as Row;
