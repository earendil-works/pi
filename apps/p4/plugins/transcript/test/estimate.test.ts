// Heights before measuring (`list/estimate.ts`): lines from text length over the column's width, an image's size from
// its reference (at most 480 px), each kind scaled by how far its measured rows were off.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { RowEstimator } from "../list/estimate.ts";

describe("the estimate", () => {
	it("grows with text over a narrower column, sizes images, learns per kind", () => {
		const estimator = new RowEstimator();
		estimator.resize(750);
		const text = { kind: "user", chars: 1000, images: [] };
		const wide = estimator.estimate(text);
		estimator.resize(375);
		assert.ok(estimator.estimate(text) > wide);
		const image = { kind: "user", chars: 0, images: [{ width: 750, height: 375 }] };
		assert.equal(estimator.estimate(image), Math.round(48 + 187.5));
		assert.equal(estimator.estimate({ kind: "user", chars: 0, images: [{ width: 100, height: 4000 }] }), 48 + 480);
		const answer = { kind: "answer", chars: 0, images: [] };
		estimator.learn(answer, 112);
		assert.equal(estimator.estimate(answer), 112);
	});
});
