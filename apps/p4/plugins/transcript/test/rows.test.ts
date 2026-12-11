// The transcript's rows (`rows.ts`, pure; ERNDL-1267 test 5): every row kind from a fixture transcript; a run of
// calls and every answer's thinking between two texts one activity row, keyed after the row before it, opened into its
// steps' rows; an answer of only thinking its run's, reported as its answer; an append leaves every earlier row the
// same object; a page loaded before keeps every later row's object; the live tail keyed as its committed rows (the
// answer, the run's line, a compaction's marker), kept while its rows stay the same; an input entry
// (`pi.harness.input`) a user row as `pi.user` is.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { INPUT_ENTRY } from "@earendil-works/p4/v1/harness";
import type { EntryRecord, TranscriptItem } from "@earendil-works/p4/v1/web";
import { RowCache } from "../row-cache.ts";
import {
	afterKey,
	answerKey,
	CallCache,
	committedRows,
	goingRow,
	lastIndex,
	type Row,
	stepId,
	type TailRow,
	tailRows,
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
		const opened = committedRows(items, new Set([stepId(activity.steps[0]!)]), cache, calls, NONE);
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
		const open = new Set(["x1"]);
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
		const rows = committedRows(items, new Set(["o1"]), cache, calls, NONE);
		assert.deepEqual(kinds(rows), ["edge", "activity", "call", "user"]);
		const orphan = rows[2] as Extract<Row, { kind: "call" }>;
		assert.deepEqual(
			[orphan.call.toolCall, orphan.call.name, orphan.call.result !== undefined],
			["o1", "bash", true],
		);
		const paged = committedRows([earlier, ...items.slice(1)], new Set(["o1"]), cache, calls, NONE);
		assert.deepEqual(kinds(paged), ["edge", "activity", "call", "user"]);
		assert.deepEqual((paged[2] as Extract<Row, { kind: "call" }>).call.args, { command: "ls" });
	});
});

describe("standalone tools' calls", () => {
	const OPEN = "pi__things__workspace__open";
	const SHOWN: ReadonlySet<string> = new Set([OPEN]);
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

	it("puts a settled script's calls of one right after the script, ending its activity, each with its turn", () => {
		id = 0;
		const items: TranscriptItem[] = [
			input(anna),
			assistant([call("s1", "codemode"), call("c2")], "toolUse"),
			script("s1", [listed(1, "bash"), listed(2, OPEN)]),
			result("c2"),
			assistant([call("c3")], "toolUse"),
			result("c3"),
		];
		const rows = committedRows(items, new Set(), new RowCache(), new CallCache(), SHOWN);
		assert.deepEqual(
			rows.map((row) => row.key),
			["edge", "e:1", "act:e:1", "n:s1/c2", "act:n:s1/c2"],
		);
		const nested = rows[3] as Extract<Row, { kind: "nested" }>;
		assert.deepEqual([nested.call.toolCall, nested.toolCall, nested.call.turn], ["s1", "s1/c2", anna]);
		// Without the tool standalone: one activity, as before.
		assert.deepEqual(kinds(committedRows(items, new Set(), new RowCache(), new CallCache(), NONE)), [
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
			committedRows(items, new Set(), new RowCache(), new CallCache(), SHOWN).map((row) => row.key),
			["edge", "e:1", "act:e:1", "c:o1", "act:c:o1"],
		);
	});

	it("knows a turn's author only from an input after a turn's end, never above the loaded entries or a gap", () => {
		id = 0;
		const bob = { kind: "person", person: "p2", name: "Bob" };
		const turnOf = (items: TranscriptItem[]) =>
			committedRows(items, new Set(), new RowCache(), new CallCache(), NONE)
				.flatMap((row) => (row.kind === "activity" ? row.steps : []))
				.flatMap((step) => (step.kind === "call" ? [(step.call.turn as { name?: string } | undefined)?.name] : []));
		// A steer by Bob within Anna's turn keeps Anna's; after the answer, Bob's own turn.
		assert.deepEqual(
			turnOf([
				input(anna),
				assistant([call("c1")], "toolUse"),
				result("c1"),
				input(bob),
				assistant([call("c2")], "toolUse"),
				result("c2"),
				assistant([{ type: "text", text: "done" }]),
				input(bob),
				assistant([call("c3")], "toolUse"),
				result("c3"),
			]),
			["Anna", "Anna", "Bob"],
		);
		// Entries above to load: the first input may be a steer, so unknown until a turn ends.
		assert.deepEqual(turnOf([{ kind: "earlier" }, input(bob), assistant([call("c4")], "toolUse"), result("c4")]), [
			undefined,
		]);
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
			tailRows(slices, new Set(), RAN, SHOWN, []).map((row) => row.key),
			["n:s1/c2"],
		);
		assert.deepEqual(tailRows(slices, new Set(["n:s1/c2"]), RAN, SHOWN, []), []);
		assert.deepEqual(tailRows(slices, new Set(), RAN, NONE, []), []);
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
		const first = tailRows(slices(answer, queued), new Set(), ASKED, NONE, []);
		assert.deepEqual(
			keys(first),
			[answerKey({ timestamp: 5 }), "q:3"],
			"an answer that begins with words has no line",
		);
		assert.equal(tailRows(slices(answer, queued), new Set(), ASKED, NONE, first), first);
		assert.deepEqual(
			keys(tailRows(slices(answer, queued), new Set([answerKey({ timestamp: 5 })]), ASKED, NONE, first)),
			["q:3"],
		);
		const failed = { taskId: 9, inputs: [], reason: "model_error" } as never;
		assert.deepEqual(
			tailRows(slices(undefined, { busy: false, failure: failed }), new Set(), ASKED, NONE, []).map(
				(row) => row.kind,
			),
			["run-failed"],
		);
	});

	it("stands for the run with a line keyed as its activity will be, until a committed activity does", () => {
		const line = afterKey("act", ASKED.key);
		assert.deepEqual(keys(tailRows(slices(undefined), new Set(), ASKED, NONE, [])), [line], "before the first token");
		// A thought is the line's: the answer's row comes with its first words.
		const thinking = streaming([{ type: "thinking", thinking: "hmm" }]);
		assert.deepEqual(keys(tailRows(slices(thinking), new Set(), ASKED, NONE, [])), [line]);
		assert.deepEqual(keys(tailRows(slices(thinking), new Set(), RAN, NONE, [])), []);
		assert.deepEqual(keys(tailRows(slices(undefined, { busy: false }), new Set(), ASKED, NONE, [])), [], "idle");
		// A final answer or a stop ends the run, also in the frame before the busy slice says so.
		for (const last of [FINAL, STOPPED])
			assert.deepEqual(keys(tailRows(slices(undefined), new Set(), last, NONE, [])), [], last.key);
	});

	// An answer opening with a code fence moved the list up by an empty row's padding before its code came.
	it("draws the streaming answer once its words show; until then the run's line stands for the run", () => {
		const line = afterKey("act", ASKED.key);
		const key = answerKey({ timestamp: 5 });
		const tail = (text: string, previous: readonly TailRow[] = []) =>
			tailRows(slices(streaming([{ type: "text", text }])), new Set(), ASKED, NONE, previous);
		for (const held of ["```", "```ty", "```typescript", "| a | b |"])
			assert.deepEqual(keys(tail(held)), [line], `held back: ${JSON.stringify(held)}`);
		assert.deepEqual(keys(tail("```ts\nconst a = 1;")), [key], "a line of code");
		const drawn = tail("Here");
		assert.deepEqual(keys(drawn), [key], "words");
		// Drawn once, it stays, also while its text shows nothing new (no row comes and goes).
		assert.deepEqual(keys(tail("```", drawn)), [key]);
	});

	it("puts a streaming answer's calls after its words on a line of their own, keyed after the answer", () => {
		const note = streaming([
			{ type: "text", text: "Looking." },
			{ type: "toolCall", id: "c9", name: "bash", arguments: {} },
		]);
		const rows = tailRows(slices(note), new Set(), ASKED, NONE, []);
		assert.deepEqual(keys(rows), [answerKey({ timestamp: 5 }), afterKey("act", answerKey({ timestamp: 5 }))]);
		assert.equal((rows[1] as Extract<TailRow, { kind: "working" }>).after, true);
	});

	it("keys a compaction running as its marker will be, none once that marker is committed", () => {
		const compactions = { compactions: [{ taskId: 4 }], busy: false };
		const rows = tailRows(slices(undefined, compactions), new Set(), FINAL, NONE, []);
		assert.deepEqual(keys(rows), [afterKey("cmp", FINAL.key)]);
		// The entry is committed a frame before the live slices let go of its compaction.
		const compacted = committedRows(
			[assistant([{ type: "text", text: "Done." }]), entry("pi.compaction", undefined, { reason: "threshold" })],
			new Set(),
			new RowCache(),
			new CallCache(),
			NONE,
		);
		assert.equal(compacted.at(-1)!.key, afterKey("cmp", compacted.at(-2)!.key));
		assert.deepEqual(tailRows(slices(undefined, compactions), new Set(), compacted.at(-1)!, NONE, []), []);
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
			new Set(),
			new RowCache(),
			new CallCache(),
			NONE,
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
		const rows = committedRows([user("go"), thought], new Set(), new RowCache(), new CallCache(), NONE);
		assert.deepEqual(kinds(rows), ["edge", "user", "activity"]);
		const run = rows[2] as Extract<Row, { kind: "activity" }>;
		assert.equal(
			run.answeredAt,
			((thought as Extract<TranscriptItem, { kind: "entry" }>).entry.model?.[0] as { timestamp: number }).timestamp,
		);
	});
});

describe("an open run", () => {
	/** A run of two calls, then a compaction and a second run of one call. */
	const items = (): TranscriptItem[] => {
		id = 0;
		return [
			user("go"),
			assistant([call("c1"), call("c2")], "toolUse"),
			result("c1"),
			result("c2"),
			entry("pi.compaction", undefined, { reason: "threshold" }),
			assistant([call("c3")], "toolUse"),
			result("c3"),
		];
	};
	const rowsOf = (open: ReadonlySet<string>) => committedRows(items(), open, new RowCache(), new CallCache(), NONE);

	it("keys the rows after it as when it is closed: toggling a run re-keys nothing", () => {
		const closed = rowsOf(new Set());
		const first = closed.find((row) => row.kind === "activity")!.key;
		const opened = rowsOf(new Set(["c1"]));
		assert.deepEqual(
			opened.filter((row) => !(row.kind === "call" || row.kind === "thought")).map((row) => row.key),
			closed.map((row) => row.key),
		);
		assert.deepEqual(
			opened.filter((row) => row.kind === "call").map((row) => (row as Extract<Row, { kind: "call" }>).run),
			[first, first],
		);
	});

	// Keys follow the row before: a page loaded above gives the first run there the key `act:edge` the open one had.
	it("stays open by its first step, never by its key, across a page loaded above", () => {
		id = 0;
		const window: TranscriptItem[] = [{ kind: "earlier" }, assistant([call("w1")], "toolUse"), result("w1")];
		const cache = new RowCache<Row>();
		const calls = new CallCache();
		const shown = committedRows(window, new Set(["w1"]), cache, calls, NONE);
		assert.deepEqual(kinds(shown), ["edge", "activity", "call"], "the run below the edge, open");
		const page: TranscriptItem[] = [assistant([call("p1")], "toolUse"), result("p1"), user("and then")];
		const paged = committedRows([...page, ...window.slice(1)], new Set(["w1"]), cache, calls, NONE);
		const runs = paged.filter((row) => row.kind === "activity") as Extract<Row, { kind: "activity" }>[];
		assert.deepEqual(
			runs.map((run) => [run.key, run.open]),
			[
				["act:edge", false],
				[`act:${paged[paged.indexOf(runs[1]!) - 1]!.key}`, true],
			],
		);
	});

	it("is the run's line while the agent works, its steps below it never: no second line in the tail", () => {
		id = 0;
		const going = [user("go"), assistant([call("c1")], "toolUse"), result("c1")];
		const closed = committedRows(going, new Set(), new RowCache(), new CallCache(), NONE);
		const run = closed.at(-1)!.key;
		const opened = committedRows(going, new Set(["c1"]), new RowCache(), new CallCache(), NONE);
		assert.equal(opened.at(-1)!.kind, "call", "its step row is the last row");
		const last = opened[lastIndex(opened)]!;
		assert.equal(last.key, run);
		assert.equal((goingRow(last, true, false) as Extract<Row, { kind: "activity" }>).state, "going");
		const slices = {
			answer: undefined,
			busy: true,
			failure: undefined,
			compactions: undefined,
			queued: [],
			nested: new Map(),
		};
		assert.deepEqual(tailRows(slices, new Set(opened.map((row) => row.key)), last, NONE, []), []);
	});
});

describe("a run's line while the agent works", () => {
	const run = (answeredAt: number | undefined) =>
		({ kind: "activity", key: "act:e:1", steps: [], open: false, answeredAt, state: "settled" }) as unknown as Row;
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
		const line = tailRows(slices, new Set(), ASKED, NONE, [])[0] as Extract<TailRow, { kind: "working" }>;
		assert.equal(line.state, "answered");
	});
});

/** Committed rows a tail follows: a person's input, a run's line, a final answer, a stop. */
const ASKED = { kind: "user", key: "e:1", entry: {} } as Row;
const RAN = {
	kind: "activity",
	key: "act:e:1",
	steps: [],
	open: false,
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
