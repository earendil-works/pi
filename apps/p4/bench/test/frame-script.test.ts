// The page's script time per frame from a CPU profile (`bench/support/frame-script.ts`), against a fixed profile of
// three 60 Hz frames sampled every millisecond: script samples count up to the next sample, split at a frame's edge;
// idle, the browser's own work and the tree's top count nothing; the collector counts; a sample whose next one was
// recorded earlier counts nothing; a profile without samples is frames of 0.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type CpuProfile, scriptPerFrame } from "../support/frame-script.ts";

/** The profile's nodes: the top, the browser's work, idle, a script function, the collector. */
const NODES = [
	{ id: 1, callFrame: { functionName: "(root)" } },
	{ id: 2, callFrame: { functionName: "(program)" } },
	{ id: 3, callFrame: { functionName: "(idle)" } },
	{ id: 4, callFrame: { functionName: "flush" } },
	{ id: 5, callFrame: { functionName: "(garbage collector)" } },
];

/** A profile of 50 ms (three frames) with one sample each millisecond, sample `i` at `i` ms being `nodeAt(i)`. */
function profile(nodeAt: (ms: number) => number): CpuProfile {
	const samples = Array.from({ length: 50 }, (_, ms) => nodeAt(ms));
	return {
		nodes: NODES,
		startTime: 0,
		endTime: 50_000,
		samples,
		timeDeltas: samples.map((_, i) => (i === 0 ? 0 : 1000)),
	};
}

/** `frames` rounded to a microsecond. */
const rounded = (frames: readonly number[]) => frames.map((ms) => Math.round(ms * 1000) / 1000);

describe("script time per frame", () => {
	it("counts script samples to the next sample, split at the frames' edges; idle, program and root count nothing", () => {
		// Frame 0 [0, 16.7 ms): 4 ms of script, then idle. Frame 1: the browser's work, and the sample at 33 ms (script)
		// from 33 to 33.3 ms. Frame 2 [33.3, 50 ms): the rest of that sample (0.667 ms), 10 ms of script, 2 ms of the
		// collector, then idle.
		const frames = scriptPerFrame(
			profile((ms) => {
				if (ms < 4) return 4;
				if (ms < 17) return 3;
				if (ms < 33) return ms === 20 ? 1 : 2;
				if (ms < 44) return 4;
				if (ms < 46) return 5;
				return 3;
			}),
		);
		assert.deepEqual(rounded(frames), [4, 0.333, 12.667]);
	});

	it("counts nothing for a sample whose next one was recorded earlier (a negative delta)", () => {
		// Script at 5 ms to the next sample at 7 ms; script at 7 ms whose next sample came at 6 ms; idle at 6 ms.
		const frames = scriptPerFrame({
			nodes: NODES,
			startTime: 0,
			endTime: 20_000,
			samples: [4, 4, 3],
			timeDeltas: [5000, 2000, -1000],
		});
		assert.deepEqual(rounded(frames), [2, 0]);
	});

	it("gives frames of 0 for a profile without samples", () => {
		assert.deepEqual(scriptPerFrame({ nodes: NODES, startTime: 0, endTime: 40_000 }), [0, 0, 0]);
	});
});
