// Which tool calls ended while a transcript watched (`arrivals.ts`): a script's call seen running and then ending (its
// slot's summary) is told once, with its last details and its script's turn's author; one ending in the same moment as
// its script is told from the script's result (its details the last seen); a call never seen running (over when the
// transcript came) and one that ended with an error are never told; a top-level call ends with its result entry (its
// details), not before; only the tools asked for are followed.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { InputAuthor, SessionId } from "@earendil-works/p4/v1";
import type { EntryRecord, TranscriptItem } from "@earendil-works/p4/v1/web";
import { Arrivals } from "../arrivals.ts";
import type { ArrivedCall } from "../contract.web.ts";
import type { LiveNestedSlot, LiveSlot } from "../live-store.ts";
import type { CallRef } from "../rows.ts";

const SESSION = "s1" as SessionId;
const OPEN = "p4__things__workspace__open";
const ANNA: InputAuthor = { kind: "person", person: "p1" as never, name: "Anna" };

/** Arrivals following `OPEN`, and what they told. */
function arrivals() {
	const told: ArrivedCall[] = [];
	const a = new Arrivals(
		SESSION,
		(tool) => tool === OPEN,
		(call) => told.push(call),
	);
	a.refs(new Map([["s1", { turn: ANNA, args: { code: "x" } } as unknown as CallRef]]));
	return { a, told };
}

const script = (status: LiveSlot["status"] = "running"): ReadonlyMap<string, LiveSlot> =>
	new Map([["s1", { callId: "s1", name: "codemode", status } as LiveSlot]]);

const nested = (slot: Partial<LiveNestedSlot>): ReadonlyMap<string, readonly LiveNestedSlot[]> =>
	new Map([
		[
			"s1",
			[
				{
					callId: "s1/c1",
					name: OPEN,
					status: "running",
					parentCallId: "s1",
					arguments: { thing: "t1" },
					...slot,
				} as LiveNestedSlot,
			],
		],
	]);

let ids = 0;
const result = (toolCallId: string, toolName: string, details?: object, isError = false): TranscriptItem => ({
	kind: "entry",
	entry: {
		id: ++ids,
		kind: "pi.tool-result",
		model: [{ role: "toolResult", toolCallId, toolName, content: [], isError, ...(details ? { details } : {}) }],
	} as unknown as EntryRecord,
});

const DETAILS = { thing: "t1", workspace: "w1", to: { person: "p1", name: "Anna" } };

describe("arrivals", () => {
	it("tells a script's call seen running once, when its summary comes, with its details and turn", () => {
		const { a, told } = arrivals();
		a.items([]);
		a.live(script(), nested({}));
		assert.deepEqual(told, []);
		a.live(script(), nested({ status: "done", details: DETAILS, summary: { isError: false } }));
		a.live(script(), nested({ status: "done", details: DETAILS, summary: { isError: false } }));
		assert.deepEqual(told, [{ name: OPEN, session: SESSION, args: { thing: "t1" }, details: DETAILS, turn: ANNA }]);
	});

	it("tells one that ended with its script in one moment from the script's result, its details the last seen", () => {
		const { a, told } = arrivals();
		a.items([]);
		a.live(script(), nested({ details: DETAILS }));
		// The script's result comes before the frame that drops the slots (the items are heard at once).
		a.items([result("s1", "codemode", { calls: [{ id: 1, name: OPEN, args: "{}", status: "ok" }] })]);
		a.live(new Map(), new Map());
		assert.deepEqual(
			told.map((call) => call.details),
			[DETAILS],
		);
	});

	it("never tells a call over when the transcript came, nor one that failed", () => {
		const { a, told } = arrivals();
		a.items([result("s1", "codemode", { calls: [{ id: 1, name: OPEN, args: "{}", status: "ok" }] })]);
		// Over when the transcript came, seen twice: never told.
		a.live(script(), nested({ status: "done", details: DETAILS, summary: { isError: false } }));
		a.live(script(), nested({ status: "done", details: DETAILS, summary: { isError: false } }));
		a.live(
			new Map([["s2", { callId: "s2", name: "codemode", status: "running" } as LiveSlot]]),
			new Map([
				[
					"s2",
					[
						{
							callId: "s2/c1",
							name: OPEN,
							status: "running",
							parentCallId: "s2",
							arguments: {},
						} as LiveNestedSlot,
					],
				],
			]),
		);
		a.live(
			new Map([["s2", { callId: "s2", name: "codemode", status: "running" } as LiveSlot]]),
			new Map([
				[
					"s2",
					[
						{
							callId: "s2/c1",
							name: OPEN,
							status: "done",
							parentCallId: "s2",
							arguments: {},
							summary: { isError: true },
						} as LiveNestedSlot,
					],
				],
			]),
		);
		assert.deepEqual(told, []);
	});

	it("tells a top-level call when its result entry comes, with the result's details", () => {
		const { a, told } = arrivals();
		a.items([]);
		a.live(new Map([["s1", { callId: "s1", name: OPEN, status: "running" } as LiveSlot]]), new Map());
		a.live(new Map([["s1", { callId: "s1", name: OPEN, status: "done" } as LiveSlot]]), new Map());
		assert.deepEqual(told, []);
		a.items([result("s1", OPEN, DETAILS)]);
		assert.deepEqual(told, [{ name: OPEN, session: SESSION, args: { code: "x" }, details: DETAILS, turn: ANNA }]);
	});

	it("follows only the tools asked for", () => {
		const { a, told } = arrivals();
		a.items([]);
		a.live(new Map([["s1", { callId: "s1", name: "bash", status: "running" } as LiveSlot]]), new Map());
		a.items([result("s1", "bash", DETAILS)]);
		assert.deepEqual(told, []);
	});
});
