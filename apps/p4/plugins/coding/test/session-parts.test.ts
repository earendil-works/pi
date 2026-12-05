// The coding app's rule over its registry (ERNDL-1278 test 3, the rule itself): `transcript` and `composer` take the
// first entry in plugin order, else the transcript plugin's tokens; a second entry for a slot is unused while the first
// is there and applies once it goes; `header` takes every entry in plugin order. The page cases draw it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SessionComposer, Transcript } from "@earendil-works/p4/v1/web";
import type { CodingSessionPart } from "../contract.web.ts";
import { frameParts } from "../session-parts.ts";

const first = () => null;
const second = () => null;
const item = () => null;

describe("the session frame's parts", () => {
	it("falls back to the transcript plugin's tokens with no entry", () => {
		const parts = frameParts([]);
		assert.equal(parts.Transcript, Transcript);
		assert.equal(parts.Composer, SessionComposer);
		assert.deepEqual(parts.header, []);
	});

	it("takes the first transcript and composer in plugin order, and the next once the first goes", () => {
		const entries: CodingSessionPart[] = [
			{ slot: "transcript", part: "a.transcript", Transcript: first },
			{ slot: "header", part: "a.chip", Item: item },
			{ slot: "composer", part: "b.composer", Composer: second },
			{ slot: "transcript", part: "b.transcript", Transcript: second },
			{ slot: "header", part: "b.chip", Item: item },
		];
		const parts = frameParts(entries);
		assert.equal(parts.Transcript, first);
		assert.equal(parts.Composer, second);
		assert.deepEqual(
			parts.header.map((entry) => entry.part),
			["a.chip", "b.chip"],
		);
		assert.equal(frameParts(entries.slice(1)).Transcript, second);
	});
});
