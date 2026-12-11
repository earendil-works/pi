// A call as its card sees it (`cards.ts`): its status from its result (its last diagnostic: interrupted, cancelled; its
// error flag), else from its live slot (sleeping and waiting as parked), else pending while the run goes on and
// interrupted after; its fields live from the slot (output, details, nested calls), then settled from the result (text,
// images, a script's listed calls); the activity row's words from the cards' summaries and the generic words (also for
// a call known only by its result); where a call's result shows: nowhere without a `Result`, after the answer by
// default, else as its card's `hasResult` says, given the call as it ended (pending while it runs).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/p4/v1/testing";
import type { EntryRecord } from "@earendil-works/p4/v1/web";
import { activityWords, callStatus, resultPlacement, toolCallOf } from "../cards.ts";
import type { ToolCall, ToolCard, ToolCardEntry } from "../contract.web.ts";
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
	turn: undefined,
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
});

describe("the activity row's words", () => {
	/** A card for bash whose summary says "ran". */
	const cards = new Map([
		[
			"bash",
			{
				value: {
					tool: "bash",
					card: { summary: (count: number) => ({ message: { namespace: "t", key: "ran", params: [] }, count }) },
				} as ToolCardEntry,
				plugin: "p",
			},
		],
	]);
	const words = (calls: readonly CallRef[]) =>
		activityWords(
			calls,
			cards,
			(message) => `${message.key} ${message.params.join()}`,
			(tool, count) => `used ${tool} ${count}`,
			(parts) => parts.join(", "),
		);

	it("each carded tool's summary, each other tool by its name and count, in the order the tools came", () => {
		const calls = [
			{ ...call(), name: "read" },
			call(),
			{ ...call(), id: "c2" },
			{ ...call(), id: "c3", name: "read" },
			{ ...call(), id: "c4", name: "web_fetch" },
		];
		assert.equal(words(calls), "used read 2, ran 2, used web_fetch 1");
	});

	// Astra, round 1 (must 7's recheck): a result whose call isn't loaded has no arguments for its tool's card.
	it("a call known only by its result counts in the generic words, also for a carded tool", () => {
		const orphan: CallRef = { ...call(result([])), kind: "result", toolCall: "c2", args: {} };
		assert.equal(words([call(), orphan]), "ran 1, used bash 1");
	});
});

describe("where a call's result shows", () => {
	/** The cards: `card` for bash. */
	const cardsOf = (card: ToolCard) =>
		new Map([["bash", { value: { tool: "bash", card } as ToolCardEntry, plugin: "p" }]]);
	const Result = () => null;

	it("nowhere without a card or without a Result, after the answer for a Result without hasResult", () => {
		assert.equal(resultPlacement(undefined, ids.session("s"))(call()), false);
		assert.equal(resultPlacement(cardsOf({ hasResult: () => "inline" }), ids.session("s"))(call()), false);
		assert.equal(resultPlacement(cardsOf({ Result }), ids.session("s"))(call()), "after");
	});

	it("as hasResult says, given the call as it ended: pending while it runs, then from its result", () => {
		const seen: ToolCall[] = [];
		const placement = resultPlacement(
			cardsOf({
				Result,
				hasResult: (each) => {
					seen.push(each);
					return each.status === "done" ? "inline" : false;
				},
			}),
			ids.session("s"),
		);
		assert.equal(placement(call()), false);
		assert.equal(placement(call(result([{ type: "text", text: "ok" }]))), "inline");
		assert.equal(placement(call(result([], true))), false);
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
