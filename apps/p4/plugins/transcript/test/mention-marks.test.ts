// The composer's marks on mentions the agent can't read (`mention-marks.ts`), with mocked timers: a changed set of
// mention chips is checked once, 300 ms after it last changed; typing between unchanged chips asks nothing; only the
// unavailable ones are marked; an answer to an older ask is dropped; a failed ask keeps the marks; at most
// `MENTIONS_MAX` chips are asked about; no `check` marks nothing, and a `check` that arrives later asks at `recheck`;
// a closed composer asks nothing more. The answers are kept by subject: a changed set asks only about the subjects with
// no answer (one question for two chips of one subject); a recheck asks about every chip and replaces them, and one cut
// short by a newer ask is owed to the next; a subject that leaves the draft (a chip deleted, the draft sent) loses its
// answer, so it is asked about again when it comes back, also when its ask was still under way.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { MENTIONS_MAX, type MentionAvailability, type MentionTypeName, PartyMention } from "@earendil-works/p4/v1";
import type { Message } from "../chips.tsx";
import { CHECK_PAUSE_MS, mentionMarks } from "../mention-marks.ts";

/** A mention chip `id`, its subject naming whether the test's check answers it unavailable. */
const chip = (id: string, readable = true) => ({
	kind: "mention" as const,
	id,
	label: id,
	type: PartyMention.name as MentionTypeName,
	subject: { id, readable },
});

/** One ask of the test's check: what it asked about, and how to answer it. */
type Ask = {
	readonly asked: readonly unknown[];
	readonly answer: (answers: readonly MentionAvailability[]) => void;
	readonly fail: () => void;
};

let asks: Ask[];

/** The test's check: each ask waits for the test to answer it. */
const check = (mentions: readonly { readonly subject: unknown }[]) =>
	new Promise<readonly MentionAvailability[]>((resolve, reject) => {
		asks.push({
			asked: mentions.map(({ subject }) => subject),
			answer: resolve,
			fail: () => reject(new Error("away")),
		});
	});

/** Lets the answered asks' `then` run. */
const settled = () => new Promise<void>((resolve) => setImmediate(resolve));

beforeEach(() => {
	asks = [];
	mock.timers.enable({ apis: ["setTimeout"] });
});

afterEach(() => mock.timers.reset());

describe("the composer's mention marks", () => {
	it("check a changed set of chips once, 300 ms after it last changed; typing between them asks nothing", () => {
		const marks = mentionMarks(() => check);
		marks.track(["ask ", chip("a")]);
		mock.timers.tick(CHECK_PAUSE_MS - 1);
		marks.track(["ask ", chip("a"), " ", chip("b")]);
		mock.timers.tick(CHECK_PAUSE_MS - 1);
		assert.equal(asks.length, 0, "nothing asked before the pause");
		mock.timers.tick(1);
		assert.equal(asks.length, 1, "asked once the set rested");
		const value: Message = ["ask ", chip("a"), " and more", chip("b"), " text"];
		marks.track(value);
		marks.track([...value, " typed"]);
		mock.timers.tick(CHECK_PAUSE_MS * 3);
		assert.equal(asks.length, 1, "typing between unchanged chips asks nothing");
		marks.close();
	});

	it("mark only the chips answered unavailable", async () => {
		const marks = mentionMarks(() => check);
		marks.track([chip("a"), chip("b"), chip("c")]);
		mock.timers.tick(CHECK_PAUSE_MS);
		asks[0]!.answer(["readable", "unavailable", "readable"]);
		await settled();
		assert.deepEqual([...marks.read().unavailable], ["b"]);
		assert.deepEqual([...marks.read().checked], ["a", "b", "c"], "the chips the answer covered");
		marks.close();
	});

	it("drop an answer to an older ask, and keep the marks when an ask fails", async () => {
		const marks = mentionMarks(() => check);
		marks.track([chip("a")]);
		mock.timers.tick(CHECK_PAUSE_MS);
		marks.track([chip("a"), chip("b")]);
		mock.timers.tick(CHECK_PAUSE_MS);
		asks[1]!.answer(["readable", "unavailable"]);
		asks[0]!.answer(["unavailable"]);
		await settled();
		assert.deepEqual([...marks.read().unavailable], ["b"], "the older answer dropped");
		marks.recheck();
		asks[2]!.fail();
		await settled();
		assert.deepEqual([...marks.read().unavailable], ["b"], "a failed ask keeps the marks");
		marks.close();
	});

	it(`ask about the first ${MENTIONS_MAX} chips only`, () => {
		const marks = mentionMarks(() => check);
		marks.track(Array.from({ length: MENTIONS_MAX + 1 }, (_, index) => chip(`m${index}`)));
		mock.timers.tick(CHECK_PAUSE_MS);
		assert.equal(asks[0]!.asked.length, MENTIONS_MAX, "asked about the first ones only");
		marks.close();
	});

	it("without a check mark nothing; a check that arrives later asks at the recheck", async () => {
		let current: typeof check | undefined;
		const marks = mentionMarks(() => current);
		marks.track([chip("a")]);
		mock.timers.tick(CHECK_PAUSE_MS);
		assert.equal(asks.length, 0);
		assert.equal(marks.read().unavailable.size, 0);
		current = check;
		marks.recheck();
		asks[0]!.answer(["unavailable"]);
		await settled();
		assert.deepEqual([...marks.read().unavailable], ["a"]);
		marks.close();
	});

	it("ask only about the subjects with no answer, once per subject", async () => {
		const marks = mentionMarks(() => check);
		marks.track([chip("a"), chip("b", false)]);
		mock.timers.tick(CHECK_PAUSE_MS);
		asks[0]!.answer(["readable", "unavailable"]);
		await settled();
		marks.track([chip("a"), chip("b", false), chip("c"), { ...chip("c"), id: "c2" }]);
		mock.timers.tick(CHECK_PAUSE_MS);
		assert.deepEqual(asks[1]!.asked, [{ id: "c", readable: true }], "the new subject alone, once");
		asks[1]!.answer(["unavailable"]);
		await settled();
		assert.deepEqual([...marks.read().unavailable], ["b", "c", "c2"]);
		assert.deepEqual([...marks.read().checked], ["a", "b", "c", "c2"]);
		marks.track([chip("b", false), chip("a")]);
		mock.timers.tick(CHECK_PAUSE_MS);
		assert.equal(asks.length, 2, "chips with answers ask nothing");
		assert.deepEqual([...marks.read().unavailable], ["b"]);
		marks.close();
	});

	it("a recheck asks about every chip and replaces the answers; one cut short is owed to the next ask", async () => {
		const marks = mentionMarks(() => check);
		marks.track([chip("a"), chip("b")]);
		mock.timers.tick(CHECK_PAUSE_MS);
		asks[0]!.answer(["readable", "readable"]);
		await settled();
		marks.recheck();
		assert.deepEqual(
			asks.map(({ asked }) => asked.length),
			[2, 2],
			"the focus asks about every chip",
		);
		// A chip added before the recheck's answer: its ask cuts the recheck short and asks about every chip again.
		marks.track([chip("a"), chip("b"), chip("c")]);
		mock.timers.tick(CHECK_PAUSE_MS);
		assert.equal(asks[2]!.asked.length, 3, "the cut-short recheck is owed");
		asks[2]!.answer(["unavailable", "readable", "readable"]);
		await settled();
		assert.deepEqual([...marks.read().unavailable], ["a"], "the new answer replaced the old");
		marks.track([chip("a"), chip("b"), chip("c"), chip("d")]);
		mock.timers.tick(CHECK_PAUSE_MS);
		assert.equal(asks[3]!.asked.length, 1, "paid: the next change asks only about the new chip");
		marks.close();
	});

	it("drop the answers of subjects that leave the draft: the next draft asks again", async () => {
		const marks = mentionMarks(() => check);
		marks.track([chip("plan"), chip("other")]);
		mock.timers.tick(CHECK_PAUSE_MS);
		asks[0]!.answer(["readable", "readable"]);
		await settled();
		// A chip deleted: its subject's answer goes, with no ask needed for the rest.
		marks.track([chip("plan")]);
		mock.timers.tick(CHECK_PAUSE_MS);
		assert.equal(asks.length, 1, "the chips left have their answers");
		marks.track([chip("plan"), { ...chip("other"), id: "other-again" }]);
		mock.timers.tick(CHECK_PAUSE_MS);
		assert.deepEqual(asks[1]?.asked, [{ id: "other", readable: true }], "a deleted chip's subject asked again");
		asks[1]!.answer(["readable"]);
		await settled();
		// Enter sends: the field empties, the composer stays and keeps the focus.
		marks.track([]);
		mock.timers.tick(CHECK_PAUSE_MS);
		assert.equal(marks.read().unavailable.size + marks.read().checked.size, 0, "an empty draft marks nothing");
		marks.track([{ ...chip("plan"), id: "next-draft" }]);
		mock.timers.tick(CHECK_PAUSE_MS);
		assert.equal(asks.length, 3, "a sent draft's subject is asked about again in the next draft");
		marks.close();
	});

	it("drop an ask under way when the chips change: a chip removed and put back is asked about again", async () => {
		const marks = mentionMarks(() => check);
		marks.track([chip("plan")]);
		mock.timers.tick(CHECK_PAUSE_MS);
		// The ask is under way; its chip is removed and put back within the pause.
		marks.track([]);
		mock.timers.tick(100);
		marks.track([{ ...chip("plan"), id: "back" }]);
		asks[0]!.answer(["readable"]);
		await settled();
		mock.timers.tick(CHECK_PAUSE_MS);
		assert.equal(asks.length, 2, "an answer about the chips before the change answers none now");
		marks.close();
	});

	it("ask nothing more once closed", () => {
		const marks = mentionMarks(() => check);
		marks.track([chip("a")]);
		marks.close();
		mock.timers.tick(CHECK_PAUSE_MS);
		assert.equal(asks.length, 0);
	});
});
