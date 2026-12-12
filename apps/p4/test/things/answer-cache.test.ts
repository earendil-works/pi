// One answer per source and change (`answer-cache.ts`): the same object while the source and each input are the same,
// a new one built when an input changed (by identity, never by value), one per source (another source builds its own),
// and nothing kept once the source is gone.

import "@earendil-works/p4/v1";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { answerCache } from "../../src/things/answer-cache.ts";
import { collected } from "../until.ts";

/** A list's value as a source, its answer counted per build. */
function counted() {
	let builds = 0;
	const answerOf = answerCache((list: { readonly rows: readonly string[] }, grant: object | undefined) => {
		builds += 1;
		return { kind: "ready", rows: list.rows, grant } as const;
	});
	return { answerOf, builds: () => builds };
}

describe("an answer cache", () => {
	it("answers the same object while the source and its inputs are the same", () => {
		const { answerOf, builds } = counted();
		const list = { rows: ["a"] };
		const grant = new Set(["read"]);
		const first = answerOf(list, grant);
		assert.equal(answerOf(list, grant), first);
		assert.equal(builds(), 1);
	});

	it("builds a new answer when an input changed, by identity, and one per source", () => {
		const { answerOf, builds } = counted();
		const list = { rows: ["a"] };
		const first = answerOf(list, new Set(["read"]));
		const regranted = answerOf(list, new Set(["read"]));
		assert.notEqual(regranted, first, "an equal new input is a change");
		const other = answerOf({ rows: ["a"] }, undefined);
		assert.notEqual(other, regranted);
		assert.equal(builds(), 3);
	});

	it("keeps nothing once the source is gone", async () => {
		const { answerOf } = counted();
		let list: { rows: readonly string[] } | undefined = { rows: ["a"] };
		const answer = new WeakRef(answerOf(list, undefined));
		const source = new WeakRef(list);
		list = undefined;
		assert.ok(await collected([source, answer]));
	});
});
