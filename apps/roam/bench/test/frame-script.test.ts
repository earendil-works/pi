// The page's script time per drawn frame from a CPU profile (`bench/support/frame-script.ts`), against fixed profiles:
// script samples count up to the next sample, inside the frames the page drew (from one frame's start to the next),
// also when the profile starts out of phase with them (Astra's case: a 6 ms update inside one frame reads 6 ms, not two
// halves); idle, the browser's own work, the tree's top and the clock's mark count nothing; the collector counts; a
// sample recorded out of order never counts the same time twice; only the frames within the profile count, and none
// is no measurement; the page's clock placed on the profile's by the mark, refused when the mark's samples miss its
// start or end.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CLOCK_MARK, type CpuProfile, pageClock, scriptP95, scriptPerFrame } from "../support/frame-script.ts";

/** The profile's nodes: the top, the browser's work, idle, a script function, the collector, the clock's mark. */
const NODES = [
	{ id: 1, callFrame: { functionName: "(root)" } },
	{ id: 2, callFrame: { functionName: "(program)" } },
	{ id: 3, callFrame: { functionName: "(idle)" } },
	{ id: 4, callFrame: { functionName: "flush" } },
	{ id: 5, callFrame: { functionName: "(garbage collector)" } },
	{ id: 6, callFrame: { functionName: CLOCK_MARK } },
];

/** A 60 Hz frame, in microseconds. */
const FRAME = 1_000_000 / 60;

/** A profile of `ms` milliseconds sampled every `step` µs from 0, the sample at `t` µs being `nodeAt(t)`. */
function profile(ms: number, step: number, nodeAt: (t: number) => number): CpuProfile {
	const samples = Array.from({ length: (ms * 1000) / step }, (_, i) => nodeAt(i * step));
	return {
		nodes: NODES,
		startTime: 0,
		endTime: ms * 1000,
		samples,
		timeDeltas: samples.map((_, i) => (i === 0 ? 0 : step)),
	};
}

/** `frames` rounded to a microsecond. */
const rounded = (frames: readonly number[]) => frames.map((ms) => Math.round(ms * 1000) / 1000);

describe("script time per drawn frame", () => {
	it("counts a frame's script whatever the profile's phase: a 6 ms update inside one frame is 6 ms (Astra)", () => {
		// Frames start at 8.33 ms and every 16.67 ms; a 6 ms update from 13.7 ms and every 100 ms; sampled every 100 µs.
		const starts = Array.from({ length: 60 }, (_, i) => FRAME / 2 + i * FRAME);
		const frames = scriptPerFrame(
			profile(1000, 100, (t) => (t % 100_000 >= 13_700 && t % 100_000 < 19_700 ? 4 : 3)),
			starts,
		);
		const p95 = frames.toSorted((a, b) => a - b)[Math.floor(frames.length * 0.95)]!;
		assert.equal(Math.round(p95 * 1000) / 1000, 6);
		assert.equal(Math.round(frames.reduce((a, b) => a + b, 0) * 1000) / 1000, 60, "ten updates of 6 ms, none twice");
	});

	it("counts script to the next sample, split at the frames' edges, a long frame as one; idle, program, root and the mark count nothing", () => {
		// Frames [0, 10), [10, 30) (a long one), [30, 40) ms; one sample a millisecond. Frame 0: 4 ms of script, then the
		// mark. Frame 1: the browser's work, the top, then 1 ms of script from 29 ms. Frame 2: 3 ms more of that script,
		// 2 ms of the collector, then idle.
		const frames = scriptPerFrame(
			profile(40, 1000, (t) => {
				const ms = t / 1000;
				if (ms < 4) return 4;
				if (ms < 10) return 6;
				if (ms < 29) return ms === 20 ? 1 : 2;
				if (ms < 33) return 4;
				if (ms < 35) return 5;
				return 3;
			}),
			[0, 10_000, 30_000, 40_000],
		);
		assert.deepEqual(rounded(frames), [4, 1, 5]);
	});

	it("never counts the same time twice for a sample recorded out of order (Astra)", () => {
		// Script at 0, 5 and 4 ms (out of order), idle at 10 ms: in time order 0, 4, 5, 10, so 10 ms of script.
		const frames = scriptPerFrame(
			{ nodes: NODES, startTime: 0, endTime: 10_000, samples: [4, 4, 4, 3], timeDeltas: [0, 5000, -1000, 6000] },
			[0, 10_000],
		);
		assert.deepEqual(rounded(frames), [10]);
	});

	it("places the page's clock on the profile's by the mark's samples", () => {
		// The profile's clock runs 7 s ahead of the page's: the mark ran from the page's 100 to 103 ms, sampled every
		// 100 µs from the profile's 7,100,000 µs.
		const marked: CpuProfile = {
			nodes: NODES,
			startTime: 7_000_000,
			endTime: 7_200_000,
			samples: Array.from({ length: 2000 }, (_, i) => (i >= 1000 && i < 1030 ? 6 : 3)),
			timeDeltas: Array.from({ length: 2000 }, (_, i) => (i === 0 ? 0 : 100)),
		};
		const clock = pageClock(marked, 100, 103, 100);
		// The mark's samples run 7,100,000 to 7,102,900: the offset is within half a sampling interval.
		assert.ok(Math.abs(clock(100) - 7_100_000) <= 50, `${clock(100)}`);
		assert.throws(
			() => pageClock({ ...marked, samples: marked.samples!.map(() => 3) }, 100, 103, 100),
			/can't be placed/,
		);
	});

	// Astra, round 1 (must 10's third recheck): the sampler missed the mark's last 2 ms, so its samples put the page's
	// clock 1 ms off and a 4.5 ms p95 read 3.5 ms.
	it("refuses to place the clock by a mark whose samples miss its start or end; placed, a 4.5 ms p95 reads 4.5 ms", () => {
		// The profile's clock 7 s ahead; the mark from the page's 0 to 3 ms; a 4.5 ms update ending at 26.6 ms and every
		// 100 ms; frames from the page's 10 ms on, every 16.7 ms.
		const sampled = (missed: boolean): CpuProfile => {
			const times = Array.from({ length: 10_000 }, (_, i) => i * 100).filter(
				(t) => !missed || t < 1000 || t >= 3000,
			);
			return {
				nodes: NODES,
				startTime: 7_000_000,
				endTime: 8_000_000,
				samples: times.map((t) => (t < 3000 ? 6 : t % 100_000 >= 22_100 && t % 100_000 < 26_600 ? 4 : 3)),
				timeDeltas: times.map((t, i) => (i === 0 ? t : t - times[i - 1]!)),
			};
		};
		const starts = Array.from({ length: 62 }, (_, i) => 10 + ((i - 1) * 1000) / 60);
		const regular = sampled(false);
		assert.equal(scriptP95(regular, starts.map(pageClock(regular, 0, 3, 100))), 4.5);
		assert.throws(() => pageClock(sampled(true), 0, 3, 100), /the clock's mark ran 3000 µs, its samples span 900 µs/);
	});

	it("counts only the frames within the profile, none for fewer than two starts; no frame is no p95, never 0 ms", () => {
		const idle = { nodes: NODES, startTime: 10_000, endTime: 40_000 };
		assert.deepEqual(scriptPerFrame(idle, [0, 5000, 20_000]), []);
		assert.deepEqual(scriptPerFrame(idle, [0, 20_000, 30_000, 50_000]), [0]);
		assert.throws(() => scriptP95(idle, [9_999, 11_000, 40_001]), /no whole drawn frame/);
	});
});
