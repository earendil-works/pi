// Who gets the agents' `open` (`open-shown.ts`, `openForViewers`): every transcript inside a session area that saw the
// call end gets the thing opened there without the focus, whoever reads it; a transcript with no area opens nothing; a
// call whose details were never seen (it ended with its script) opens by its argument.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SessionId, ThingId } from "@earendil-works/p4/v1";
import type { ArrivedCall, SessionSide } from "@earendil-works/p4/v1/web/transcript";
import { OPEN_TOOL, openForViewers } from "../open-shown.ts";

const PLAN = "t-plan" as ThingId;

/** A session area recording what it was asked to open. */
function area() {
	const opened: unknown[][] = [];
	const side = { open: (...args: unknown[]) => opened.push(args) } as unknown as SessionSide;
	return { side, opened };
}

const call = (over: Partial<ArrivedCall>): ArrivedCall => ({
	name: OPEN_TOOL,
	session: "s1" as SessionId,
	args: { thing: PLAN },
	details: { thing: PLAN },
	turn: undefined,
	...over,
});

describe("who gets the agents' open", () => {
	it("opens it in every session area that saw the call end, without the focus", () => {
		const { side, opened } = area();
		openForViewers(call({}), { side });
		openForViewers(call({}), { side });
		assert.deepEqual(opened, [
			[PLAN, { focus: false }],
			[PLAN, { focus: false }],
		]);
	});

	it("opens nothing in a transcript with no session area", () => {
		const { opened } = area();
		openForViewers(call({}), { side: undefined });
		assert.deepEqual(opened, []);
	});

	it("without details, opens by its argument", () => {
		const { side, opened } = area();
		openForViewers(call({ details: undefined }), { side });
		assert.deepEqual(opened, [[PLAN, { focus: false }]]);
	});
});
