// Heights before measuring (`list/estimate.ts`): lines from text length over the column's width, an image's size from
// its reference (at most 480 px), each kind scaled by how far its measured rows were off.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { RowEstimator } from "../list/estimate.ts";

describe("the estimate", () => {
	it("a renderer drawing nothing does not shrink the estimate of other entries", () => {
		const estimator = new RowEstimator();
		const entry = { kind: "entry", chars: 0, images: [] };
		estimator.learn(entry, 80, 600);
		estimator.learn(entry, 0, 600);
		assert.equal(estimator.estimate(entry, 600), 80);
	});

	it("grows with text over a narrower column, sizes images, learns per kind", () => {
		const estimator = new RowEstimator();
		const text = { kind: "user", chars: 1000, images: [] };
		assert.ok(estimator.estimate(text, 375) > estimator.estimate(text, 750));
		const image = { kind: "user", chars: 0, images: [{ width: 750, height: 375 }] };
		assert.equal(estimator.estimate(image, 375), Math.round(48 + 187.5));
		assert.equal(
			estimator.estimate({ kind: "user", chars: 0, images: [{ width: 100, height: 4000 }] }, 375),
			48 + 480,
		);
		const answer = { kind: "answer", chars: 0, images: [] };
		estimator.learn(answer, 112, 375);
		assert.equal(estimator.estimate(answer, 375), 112);
	});
});
