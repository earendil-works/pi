// The transcript's reveals (`reveals.ts`, pure): a text there as the transcript opened starts from what shows, any
// other from its start; one handle per text, kept; a committed answer added at the end since the last rows is written
// in, rows loaded above or a last row gone add none; whether a text on screen is still written, told to followers.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/web";
import { openedTexts, Reveals } from "../reveals.ts";
import { answerKey, type Row, thoughtId } from "../rows.ts";

const entry = (timestamp: number) =>
	({ model: [{ role: "assistant", content: [], timestamp }] }) as unknown as EntryRecord;
const user = (key: string): Row => ({ kind: "user", key, entry: entry(0) });
const answer = (at: number): Row => {
	const key = answerKey({ timestamp: at });
	return { kind: "answer", key, streamingKey: key, entry: entry(at), final: true, alone: undefined };
};
const EDGE: Row = { kind: "edge", key: "edge", more: false };

describe("a text's reveal", () => {
	it("starts from what shows for a text there as the transcript opened, else from its start; one handle per text", () => {
		const reveals = new Reveals(new Set(["a:1"]));
		assert.equal(reveals.of("a:1").from, "now");
		assert.equal(reveals.of("a:2").from, "start");
		assert.equal(reveals.of("a:2"), reveals.of("a:2"), "kept");
		assert.equal(reveals.kept("a:3"), undefined, "a committed answer never asked for has none");
		assert.equal(reveals.whole.revealing, false, "the handle of a text shown whole");
	});

	it("the texts there as it opens: the streaming answer's words and thought, the last run's thoughts", () => {
		const thought = { kind: "thought", entry: entry(7) } as const;
		const run: Row = { kind: "activity", key: "act:e:1", steps: [thought], answeredAt: undefined, state: "settled" };
		const there = openedTexts([EDGE, user("e:1"), run], { role: "assistant", content: [], timestamp: 9 } as never);
		assert.deepEqual([...there].sort(), [answerKey({ timestamp: 9 }), thoughtId(7), thoughtId(9)].sort());
		assert.deepEqual([...openedTexts([EDGE, answer(3)], undefined)], [], "a history's answers show as they are");
	});
});

describe("answers arriving at the end", () => {
	it("writes in an answer added at the end since the last rows, also one that came whole", () => {
		const reveals = new Reveals(new Set());
		reveals.arrived([EDGE, user("e:1"), answer(2)]);
		assert.equal(reveals.kept(answerKey({ timestamp: 2 })), undefined, "the opening's rows show as they are");
		reveals.arrived([EDGE, user("e:1"), answer(2), user("e:3"), answer(4)]);
		assert.equal(reveals.kept(answerKey({ timestamp: 4 }))?.from, "start");
		assert.equal(reveals.kept(answerKey({ timestamp: 2 })), undefined);
	});

	it("takes nothing as new from rows loaded above, or when the last row seen is gone", () => {
		const reveals = new Reveals(new Set());
		reveals.arrived([EDGE, answer(5)]);
		reveals.arrived([EDGE, user("e:1"), answer(2), answer(5)]);
		assert.equal(reveals.kept(answerKey({ timestamp: 2 })), undefined, "loaded above");
		reveals.arrived([EDGE, answer(6), answer(7)]);
		assert.equal(reveals.kept(answerKey({ timestamp: 7 })), undefined, "the last row seen is gone");
	});

	it("keeps the reveal of an answer streamed before it was committed, and leaves one there at the opening alone", () => {
		const reveals = new Reveals(new Set([answerKey({ timestamp: 3 })]));
		reveals.arrived([EDGE, user("e:1")]);
		const streamed = reveals.of(answerKey({ timestamp: 3 }));
		reveals.arrived([EDGE, user("e:1"), answer(3)]);
		assert.equal(reveals.kept(answerKey({ timestamp: 3 })), streamed);
		assert.equal(streamed.from, "now");
	});
});

describe("texts being written on screen", () => {
	it("says whether any is, and tells its followers only when that changes", () => {
		const reveals = new Reveals(new Set());
		let told = 0;
		const stop = reveals.subscribe(() => told++);
		reveals.writing("a:1", true);
		reveals.writing("a:1", true);
		reveals.writing("t:2", true);
		assert.equal(reveals.anyWriting(), true);
		reveals.writing("a:1", false);
		assert.equal(reveals.anyWriting(), true);
		reveals.writing("t:2", false);
		assert.equal(reveals.anyWriting(), false);
		assert.equal(told, 4);
		stop();
		reveals.writing("a:1", true);
		assert.equal(told, 4, "no longer followed");
	});
});
