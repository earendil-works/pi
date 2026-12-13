// The Pi Roam intro's drawing (`intro-blocks.ts`): its steps last about three seconds; each piece starts off the logo,
// in a corner, clockwise from the bottom left, and lands where pi.dev's logo has it; the bottom row flashes and clears
// into the word "Pi"; Pi then moves left a column at a time until "Pi Roam" is centered on the board, the R fades in
// and "oam" appears a letter at a time; the last step is the frame reduced motion shows at once.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BOARD_H, BOARD_W, type Cells, finalFrame, introSteps, OAM, roamLayout } from "../intro-blocks.ts";

/** How wide "oam" is in cells in these cases (the page measures it in its font). */
const OAM_CELLS = 7.4;

/** The cells' keys, sorted. */
const keys = (cells: Cells) => [...cells.keys()].sort();

/** The [row, column] of every cell. */
const points = (cells: Cells) => [...cells.keys()].map((key) => key.split(":").map(Number) as [number, number]);

describe("the intro's steps", () => {
	it("last about three seconds", () => {
		const ms = introSteps(OAM_CELLS).reduce((sum, step) => sum + step.ms, 0);
		assert.ok(ms > 2500 && ms < 3500, `${ms} ms`);
	});

	it("bring each piece in from a corner, clockwise from the bottom left, in the logo's colors", () => {
		const steps = introSteps(OAM_CELLS);
		const firstOf = (color: string) => steps.find((step) => [...step.frame.cells.values()].includes(color as never));
		const corner = (color: string) => {
			const step = firstOf(color);
			assert.ok(step !== undefined, `${color} shows`);
			const mine = points(step.frame.cells).filter(([y, x]) => step.frame.cells.get(`${y}:${x}`) === color);
			const row = Math.min(...mine.map(([y]) => y));
			const column = Math.min(...mine.map(([, x]) => x));
			return `${row < BOARD_H / 2 ? "top" : "bottom"} ${column < BOARD_W / 2 ? "left" : "right"}`;
		};
		assert.deepEqual(["orange", "red", "cyan", "green"].map(corner), [
			"bottom left",
			"top left",
			"top right",
			"bottom right",
		]);
	});

	it("flash the bottom row before it clears into the word", () => {
		const steps = introSteps(OAM_CELLS);
		assert.ok(steps.some((step) => [...step.frame.cells.values()].includes("flash")));
		const firstWord = steps.find((step) => step.frame.cells.size === 10);
		assert.ok(firstWord !== undefined, "the word, ten cells, settles");
		assert.ok([...firstWord.frame.cells.values()].every((color) => color === "ink"));
	});

	it("move Pi left a column at a time, then fade the R in and add oam a letter at a time", () => {
		const steps = introSteps(OAM_CELLS);
		const start = steps.findIndex((step) => step.frame.cells.size === 10);
		const columns = steps.slice(start).map((step) => Math.min(...points(step.frame.cells).map(([, x]) => x)));
		for (let i = 1; i < columns.length; i++) {
			const moved = columns[i - 1]! - columns[i]!;
			assert.ok(moved === 0 || moved === 1, `a column at a time (${moved})`);
		}
		const rs = steps.map((step) => step.frame.r).filter((r) => r > 0);
		assert.deepEqual(rs.slice(0, 4), [0.25, 0.5, 0.75, 1]);
		const letters = [...new Set(steps.map((step) => step.frame.letters))];
		assert.deepEqual(letters, [0, 1, 2, 3]);
	});

	it("end on the frame reduced motion shows", () => {
		const last = introSteps(OAM_CELLS).at(-1)!.frame;
		const final = finalFrame(OAM_CELLS);
		assert.deepEqual(keys(last.cells), keys(final.cells));
		assert.equal(last.r, final.r);
		assert.equal(last.letters, OAM.length);
	});
});

describe("the layout of Pi Roam", () => {
	it("centers the whole on the board, Pi moved whole columns", () => {
		const layout = roamLayout(OAM_CELLS);
		assert.ok(Number.isInteger(layout.shift) && layout.shift < 0);
		const left = Math.min(...points(finalFrame(OAM_CELLS).cells).map(([, x]) => x));
		const right = layout.oamX + OAM_CELLS;
		assert.ok(Math.abs(left - (BOARD_W - right)) <= 1, `margins ${left} and ${BOARD_W - right}`);
		assert.ok(layout.rX > left + 4 && layout.oamX > layout.rX + 4, "Pi, then the R, then oam");
	});
});
