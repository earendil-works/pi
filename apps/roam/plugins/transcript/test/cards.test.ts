// A call as its card sees it (`cards.ts`): its status from its result (its last diagnostic: interrupted, cancelled; its
// error flag), else from its live slot (sleeping and waiting as parked), else pending while the run goes on and
// interrupted after; its fields live from the slot (output, details, nested calls), then settled from the result (text
// without the diagnostics Durable appends, images, the time it ran, a script's listed calls); what it gave back as
// shown (a failure without output by its errors' words); a script's call as a call of the run (its error, else its live
// output, as its text, parked while its slot sleeps); a running script's calls kept per unchanged slot, and collected
// with them; the activity row's words from the cards' summaries and the generic words (also for a call known only by
// its result); where a call's result shows: nowhere without a `Result`, after the answer by default, else as its card's
// `hasResult` says, given the call as it ended (pending while it runs); a settled script's calls with their tools'
// subjects, and which of them show a result (a card's `Result` and `hasResult`, standalone tools left out).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/web";
import { collected } from "../../../test/until.ts";
import { activityWords, callStatus, nestedToolCall, resultPlacement, shownOutput, toolCallOf } from "../cards.ts";
import type { CallStatus, NestedCall, ToolCall, ToolCard, ToolCardEntry, ToolDiagnostic } from "../contract.web.ts";
import type { CallRef } from "../rows.ts";

const result = (content: object[], isError = false, diagnostics: object[] = [], details?: object) =>
	({
		id: 9,
		conversationId: 1,
		kind: "pi.tool-result",
		model: [{ role: "toolResult", toolCallId: "c1", content, isError, ...(details ? { details } : {}) }],
		data: { diagnostics },
	}) as unknown as EntryRecord;

const call = (settled?: EntryRecord, name = "bash"): CallRef => ({
	kind: "call",
	toolCall: "c1",
	name,
	args: { command: "ls" },
	entry: {} as EntryRecord,
	result: settled,
});

describe("a call's status", () => {
	it("comes from its result, else its slot, else the run", () => {
		assert.equal(callStatus(call(result([])), undefined, false), "done");
		assert.equal(callStatus(call(result([], true)), undefined, false), "error");
		assert.equal(
			callStatus(
				call(result([], true, [{ severity: "error", code: "interrupted", message: "" }])),
				undefined,
				false,
			),
			"interrupted",
		);
		assert.equal(
			callStatus(call(result([], true, [{ severity: "error", code: "aborted", message: "" }])), undefined, false),
			"cancelled",
		);
		const slot = (status: "pending" | "running" | "sleeping" | "waiting" | "done") => ({
			callId: "c1",
			name: "bash",
			status,
		});
		assert.equal(callStatus(call(), slot("running"), true), "running");
		assert.equal(callStatus(call(), slot("waiting"), true), "parked");
		assert.equal(callStatus(call(), slot("sleeping"), true), "parked");
		assert.equal(callStatus(call(), undefined, true), "pending");
		assert.equal(callStatus(call(), undefined, false), "interrupted");
	});
});

describe("a call's fields", () => {
	it("live from its slot, then settled from its result", () => {
		const slot = { callId: "c1", name: "bash", status: "sleeping" as const, output: "so far", details: { n: 1 } };
		const nested = [
			{
				callId: "c1/c1",
				parentCallId: "c1",
				parentTaskId: 2 as never,
				taskId: 3 as never,
				name: "read",
				status: "done" as const,
				arguments: { path: "a" },
				summary: { isError: false, durationMs: 5 },
			},
		];
		const live = toolCallOf(call(), slot, nested, "parked", ids.session("s1"));
		assert.equal(live.parked, true);
		assert.equal(live.output, "so far");
		assert.deepEqual(live.details, { n: 1 });
		assert.deepEqual(
			live.calls?.map(({ name, status, depth }) => [name, status, depth]),
			[["read", "done", 1]],
		);
		const image = {
			type: "image",
			mimeType: "image/png",
			ref: { kind: "entry", entry: 9, message: 0, part: 1 },
			width: 2,
			height: 3,
		};
		const listed = {
			calls: [
				{ id: 1, name: "read", args: '{"path":"a"}', status: "error", error: "no" },
				{ id: 2, name: "write", args: '{"path":"a","text":"a long te…', status: "ok" },
			],
		};
		// A settled script: code mode's result lists its nested calls.
		const settled = toolCallOf(
			call(result([{ type: "text", text: "out" }, image], false, [], listed), "codemode"),
			undefined,
			undefined,
			"done",
			ids.session("s1"),
		);
		assert.equal(settled.output, "out");
		assert.deepEqual(settled.images, [image]);
		assert.deepEqual(
			settled.calls?.map(({ toolCall, args, status }) => [toolCall, args, status]),
			[
				["c1/c1", { kind: "object", value: { path: "a" } }, "error"],
				["c1/c2", { kind: "cut", text: '{"path":"a","text":"a long te…' }, "done"],
			],
			"a short call's arguments whole, a cut one's as text",
		);
		assert.deepEqual(settled.args, { kind: "object", value: { command: "ls" } });
	});

	it("a settled script's call has its tool's subject, also as a call of the run; one listed before subjects null", () => {
		const listed = {
			calls: [
				{ id: 1, name: "write", args: '{"content":"long…', status: "ok", subject: { path: "from-script.txt" } },
				{ id: 2, name: "write", args: '{"content":"older…', status: "ok" },
			],
		};
		const settled = toolCallOf(
			call(result([], false, [], listed), "codemode"),
			undefined,
			undefined,
			"done",
			ids.session("s1"),
		);
		assert.deepEqual(settled.calls?.[0]?.subject, { path: "from-script.txt" }, "the listed subject, passed on");
		assert.equal(settled.calls?.[1]?.subject, null, "a settled script's call whose list kept none: null");
		assert.deepEqual(nestedToolCall(settled.calls![0]!).subject, { path: "from-script.txt" });
	});

	// Astra, round 1 (must 6): a tool's JSON details with a field named `calls` crashed its card.
	it("another tool's details are its own, also with a field named calls", () => {
		const ordinary = toolCallOf(
			call(result([], false, [], { calls: 3 })),
			undefined,
			undefined,
			"done",
			ids.session("s1"),
		);
		assert.deepEqual(ordinary.details, { calls: 3 });
		assert.equal(ordinary.calls, undefined);
	});

	it("its output is the tool's own: the diagnostics Durable appends for the model are its diagnostics only", () => {
		const image = { type: "image", mimeType: "image/png", ref: { kind: "entry", entry: 9, message: 0, part: 0 } };
		const note = { severity: "info", code: "image", message: "Read image file [image/png]." };
		const read = toolCallOf(
			call(
				result(
					[image, { type: "text", text: "<harness>\n[info] Read image file [image/png].\n</harness>" }],
					false,
					[note],
				),
			),
			undefined,
			undefined,
			"done",
			ids.session("s1"),
		);
		assert.equal(read.output, "", "no text of its own");
		assert.deepEqual(read.images, [image]);
		assert.deepEqual(read.diagnostics, [note]);
		const exit = { severity: "error", code: "exit_code", message: "Command exited with code 2" };
		const failed = toolCallOf(
			call(
				result(
					[
						{ type: "text", text: "ls: no such dir\n" },
						{ type: "text", text: "<harness>\n[error] Command exited with code 2\n</harness>" },
					],
					true,
					[exit],
				),
			),
			undefined,
			undefined,
			"error",
			ids.session("s1"),
		);
		assert.equal(failed.output, "ls: no such dir\n");
		// A result without diagnostics keeps every text.
		const plain = toolCallOf(
			call(
				result([
					{ type: "text", text: "a" },
					{ type: "text", text: "b" },
				]),
			),
			undefined,
			undefined,
			"done",
			ids.session("s1"),
		);
		assert.equal(plain.output, "a\nb");
	});
});

describe("how long a call ran", () => {
	it("is its result's time as Durable measured it; none while it runs or without one", () => {
		const timed = { ...result([{ type: "text", text: "ok" }]) };
		const message = (timed.model as unknown as { durationMs?: number }[])[0]!;
		message.durationMs = 2300;
		assert.equal(toolCallOf(call(timed), undefined, undefined, "done", ids.session("s1")).durationMs, 2300);
		assert.equal(toolCallOf(call(result([])), undefined, undefined, "done", ids.session("s1")).durationMs, undefined);
		const slot = { callId: "c1", name: "bash", status: "running" as const };
		assert.equal(toolCallOf(call(), slot, undefined, "running", ids.session("s1")).durationMs, undefined);
	});
});

describe("what a call gave back, as shown", () => {
	const shown = (output: string, status: CallStatus, diagnostics: ToolDiagnostic[] = []): string =>
		shownOutput({
			name: "read",
			args: { kind: "object", value: {} },
			status,
			session: ids.session("s1"),
			toolCall: "c1",
			output,
			images: [],
			diagnostics,
		});

	it("its own output, trimmed at its end; a failure without output by its errors' words, never its notes", () => {
		assert.equal(shown("a\nb\n\n", "done"), "a\nb");
		assert.equal(shown("partial\n", "error"), "partial");
		const notes: ToolDiagnostic[] = [
			{ severity: "info", code: "image", message: "Read image file [image/png]." },
			{ severity: "warn", code: "truncated", message: "Output truncated" },
			{ severity: "error", code: "tool_error", message: "ENOENT: no such file or directory, open '/a'" },
		];
		assert.equal(shown("", "error", notes), "ENOENT: no such file or directory, open '/a'");
		assert.equal(
			shown("", "interrupted", [{ severity: "error", code: "interrupted", message: "Cut by a restart" }]),
			"Cut by a restart",
		);
		assert.equal(shown("", "done", notes), "", "a call that didn't fail shows no notes");
	});
});

describe("a script's call as a call of the run", () => {
	const nested: NestedCall = {
		name: "read",
		args: { kind: "object", value: { path: "a.txt" } },
		status: "done",
		session: ids.session("s1"),
		toolCall: "c1/c1",
		depth: 1,
		durationMs: 4,
	};

	it("has its error as its text when it failed, else its live output, else none", () => {
		const failed = nestedToolCall({ ...nested, status: "error", output: "partial", error: "ENOENT" });
		assert.deepEqual(
			[failed.output, failed.status, failed.toolCall, failed.images, failed.diagnostics],
			["ENOENT", "error", "c1/c1", [], []],
		);
		assert.equal(nestedToolCall({ ...nested, output: "lines" }).output, "lines");
		const settled = nestedToolCall(nested);
		assert.deepEqual([settled.output, settled.args, settled.durationMs], ["", nested.args, 4]);
		assert.equal(Object.hasOwn(settled, "depth"), false, "no field of a nested call only");
	});

	// Astra, round 1: a waiting or sleeping call of a script reached its card unparked.
	it("is parked while its slot waits or sleeps, as a call of the run is", () => {
		const parked = nestedToolCall({ ...nested, status: "parked" });
		assert.equal(parked.parked, true);
		assert.equal(Object.hasOwn(nestedToolCall(nested), "parked"), false);
		const [waiting] = toolCallOf(call(), SCRIPT_SLOT, [child(1, "waiting")], "running", ids.session("s1")).calls!;
		assert.equal(nestedToolCall(waiting!).parked, true);
	});
});

describe("a running script's calls", () => {
	// Astra, round 1: a frame changing one call made every call of the script anew, so their cards drew again.
	it("keep an unchanged call's object as another's live output grows", () => {
		const [a, b] = [child(1, "running"), child(2, "running")];
		const before = toolCallOf(call(), SCRIPT_SLOT, [a, b], "running", ids.session("s1")).calls!;
		const after = toolCallOf(call(), SCRIPT_SLOT, [a, { ...b, output: "next" }], "running", ids.session("s1")).calls!;
		assert.strictEqual(after[0], before[0]);
		assert.notStrictEqual(after[1], before[1]);
		assert.equal(after[1]!.output, "next");
		const other = toolCallOf(call(), SCRIPT_SLOT, [a], "running", ids.session("s2")).calls!;
		assert.equal(other[0]!.session, "s2", "another session's call is its own");
	});

	it("are collected with their slots", async () => {
		const refs = (() => {
			const slots = [child(1, "running"), child(2, "running")];
			const calls = toolCallOf(call(), SCRIPT_SLOT, slots, "running", ids.session("s1")).calls!;
			return [...slots, ...calls].map((each) => new WeakRef(each));
		})();
		assert.ok(await collected(refs));
	});
});

/** A running script's slot. */
const SCRIPT_SLOT = { callId: "c1", name: "codemode", status: "running" as const };

/** The script's call `n`'s slot, as Durable keeps it. */
function child(n: number, status: "running" | "waiting") {
	return {
		callId: `c1/c${n}`,
		parentCallId: "c1",
		parentTaskId: 2 as never,
		taskId: (2 + n) as never,
		name: "bash",
		arguments: { command: "test" },
		status,
	};
}

describe("the activity row's words", () => {
	/** A card for bash whose summary says "ran" with its place; one for ls whose message takes no parameter. */
	const cards = new Map([
		[
			"bash",
			{
				value: {
					tool: "bash",
					card: {
						summary: (count: number, place: "first" | "later") => ({
							message: { namespace: "t", key: "ran", params: [count, place] },
							count,
						}),
					},
				} as ToolCardEntry,
				plugin: "p",
			},
		],
		[
			"ls",
			{
				value: {
					tool: "ls",
					card: {
						summary: (count: number) => ({ message: { namespace: "t", key: "listed", params: [] }, count }),
					},
				} as ToolCardEntry,
				plugin: "p",
			},
		],
	]);
	const words = (calls: readonly CallRef[]) =>
		activityWords(
			calls,
			cards,
			(message) => `${message.key} ${message.params.join(" ")}`,
			(tool, count, place) => `used ${tool} ${count} ${place}`,
			(parts) => parts.join(" + "),
		);

	it("each carded tool's summary, each other tool by its name and count, in the order the tools came", () => {
		const calls = [
			{ ...call(), name: "read" },
			call(),
			{ ...call(), id: "c2" },
			{ ...call(), id: "c3", name: "read" },
			{ ...call(), id: "c4", name: "web_fetch" },
		];
		assert.equal(words(calls), "used read 2 first + ran 2 later + used web_fetch 1 later");
	});

	it("tells each part its place and keeps its case: the first part may be any tool's", () => {
		assert.equal(
			words([call(), { ...call(), toolCall: "c2", name: "Web_Fetch" }]),
			"ran 1 first + used Web_Fetch 1 later",
		);
		// A summary message without parameters is given the count as its one.
		assert.equal(words([{ ...call(), name: "ls" }, call()]), "listed 1 + ran 1 later");
	});

	// Astra, round 1 (must 7's recheck): a result whose call isn't loaded has no arguments for its tool's card.
	it("a call known only by its result counts in the generic words, also for a carded tool", () => {
		const orphan: CallRef = { ...call(result([])), kind: "result", toolCall: "c2", args: {} };
		assert.equal(words([call(), orphan]), "ran 1 first + used bash 1 later");
	});
});

describe("where a call's result shows", () => {
	/** The cards: `card` for bash. */
	const cardsOf = (card: ToolCard) =>
		new Map([["bash", { value: { tool: "bash", card } as ToolCardEntry, plugin: "p" }]]);
	const Result = () => null;

	it("nowhere without a card or without a Result, in place for a Result without hasResult", () => {
		assert.equal(resultPlacement(undefined, ids.session("s")).of(call()), false);
		assert.equal(resultPlacement(cardsOf({ hasResult: () => true }), ids.session("s")).of(call()), false);
		assert.equal(resultPlacement(cardsOf({ result: Result }), ids.session("s")).of(call()), true);
	});

	it("as hasResult says, given the call as it ended: pending while it runs, then from its result", () => {
		const seen: ToolCall[] = [];
		const placement = resultPlacement(
			cardsOf({
				result: Result,
				hasResult: (each) => {
					seen.push(each);
					return each.status === "done";
				},
			}),
			ids.session("s"),
		);
		assert.equal(placement.of(call()), false);
		assert.equal(placement.of(call(result([{ type: "text", text: "ok" }]))), true);
		assert.equal(placement.of(call(result([], true))), false);
		assert.deepEqual(
			seen.map((each) => [each.status, each.output, each.session, each.args]),
			[
				["pending", "", "s", { kind: "object", value: { command: "ls" } }],
				["done", "ok", "s", { kind: "object", value: { command: "ls" } }],
				["error", "", "s", { kind: "object", value: { command: "ls" } }],
			],
		);
	});
});

describe("which of a settled script's calls show a result", () => {
	const Result = () => null;
	/** A file card's: a result where its subject names a file (`write`), a standalone one (`open`), none for `read`. */
	const cards = new Map(
		(
			[
				[
					"write",
					{ result: Result, hasResult: (each: ToolCall) => (each.subject?.path === undefined ? false : "inline") },
				],
				["open", { result: Result, standalone: true }],
				["read", {}],
			] as const
		).map(([tool, card]) => [tool, { value: { tool, card } as ToolCardEntry, plugin: "p" }]),
	);
	const script = (calls: object[]) => call(result([], false, [], { calls }), "codemode");

	it("those whose card has a Result and says so of the call, in order; standalone tools' and others' none", () => {
		const placement = resultPlacement(cards, ids.session("s"));
		const shown = placement.nested(
			script([
				{ id: 1, name: "write", args: "{…", status: "ok", subject: { path: "a.txt" } },
				{ id: 2, name: "read", args: '{"path":"b.txt"}', status: "ok" },
				{ id: 3, name: "open", args: '{"thing":"t"}', status: "ok" },
				{ id: 4, name: "write", args: "{…", status: "ok" },
				{ id: 5, name: "write", args: "{…", status: "error", subject: { path: "c.txt" } },
			]),
		);
		assert.deepEqual(
			shown.map((each) => [each.toolCall, each.name, each.subject]),
			[
				["c1/c1", "write", { path: "a.txt" }],
				["c1/c5", "write", { path: "c.txt" }],
			],
			"only the calls their cards show a result of, built as their cards get them",
		);
	});

	it("none for a call that isn't a settled script", () => {
		const placement = resultPlacement(cards, ids.session("s"));
		assert.deepEqual(placement.nested(call(result([]))), []);
		assert.deepEqual(placement.nested(call(undefined, "codemode")), []);
		assert.deepEqual(placement.nested(script([])), []);
	});
});
