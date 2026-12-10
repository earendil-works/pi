// Who gets the agents' `open` (`open-shown.ts`, `openForAsker`): the person it was shown to, on a transcript inside a
// session area, gets the thing opened there without the focus; anyone else reading, an agent, and a transcript with no
// area open nothing; a call whose details were never seen (it ended with its script) opens by its argument and its
// turn's author.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PersonId, SessionId, ThingId } from "@earendil-works/p4/v1";
import type { ArrivedCall, SessionSide } from "@earendil-works/p4/v1/web/transcript";
import { OPEN_TOOL, openForAsker } from "../../plugins/harness/open-shown.ts";

const ANNA = "p-anna" as PersonId;
const BOB = "p-bob" as PersonId;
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
	details: { thing: PLAN, workspace: "w1", to: { person: ANNA, name: "Anna" } },
	turn: undefined,
	...over,
});

describe("who gets the agents' open", () => {
	it("opens it for the person it was shown to, without the focus", () => {
		const { side, opened } = area();
		openForAsker(call({}), { reader: ANNA, side });
		assert.deepEqual(opened, [[PLAN, { focus: false }]]);
	});

	it("opens nothing for anyone else, an agent, or a transcript with no session area", () => {
		const { side, opened } = area();
		openForAsker(call({}), { reader: BOB, side });
		openForAsker(call({}), { reader: undefined, side });
		openForAsker(call({}), { reader: ANNA, side: undefined });
		assert.deepEqual(opened, []);
	});

	it("without details, opens by its argument for its turn's author only", () => {
		const { side, opened } = area();
		const turn = { kind: "person", person: ANNA, name: "Anna" } as const;
		openForAsker(call({ details: undefined, turn }), { reader: BOB, side });
		openForAsker(call({ details: undefined, turn: undefined }), { reader: ANNA, side });
		openForAsker(call({ details: undefined, turn }), { reader: ANNA, side });
		assert.deepEqual(opened, [[PLAN, { focus: false }]]);
	});
});
