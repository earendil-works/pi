// The Pi Roam intro's drawing (`intro-blocks.ts`): its steps last about three seconds; each piece starts off the logo,
// in a corner, clockwise from the bottom left, and lands where pi.dev's logo has it; the bottom row flashes and clears
// into the word "Pi", which takes the Pi symbol's colors and moves left a column at a time until the lockup is
// centered on the board, "ROAM" appearing a letter at a time; the last step is the frame reduced motion shows at once.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BOARD_H, BOARD_W, type Cells, finalFrame, introSteps, lockup, ROAM_LETTERS } from "../intro-blocks.ts";

/** The cells' keys, sorted. */
const keys = (cells: Cells) => [...cells.keys()].sort();

/** The [row, column] of every cell. */
const points = (cells: Cells) => [...cells.keys()].map((key) => key.split(":").map(Number) as [number, number]);

describe("the intro's steps", () => {
	it("last about three seconds", () => {
		const ms = introSteps().reduce((sum, step) => sum + step.ms, 0);
		assert.ok(ms > 2500 && ms < 3500, `${ms} ms`);
	});

	it("bring each piece in from a corner, clockwise from the bottom left, in the logo's colors", () => {
		const steps = introSteps();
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
		const steps = introSteps();
		assert.ok(steps.some((step) => [...step.frame.cells.values()].includes("flash")));
		const firstWord = steps.find((step) => step.frame.cells.size === 10);
		assert.ok(firstWord !== undefined, "the word, ten cells, settles");
		assert.ok([...firstWord.frame.cells.values()].every((color) => color === "ink"));
	});

	it("give the word the Pi symbol's colors, move it left a column at a time, then add ROAM a letter at a time", () => {
		const steps = introSteps();
		const start = steps.findIndex((step) => step.frame.cells.size === 10);
		const colors = new Set(steps.slice(start).flatMap((step) => [...step.frame.cells.values()]));
		assert.deepEqual([...colors].sort(), ["blue", "coral", "ink", "yellow"]);
		const columns = steps.slice(start).map((step) => Math.min(...points(step.frame.cells).map(([, x]) => x)));
		for (let i = 1; i < columns.length; i++) {
			const moved = columns[i - 1]! - columns[i]!;
			assert.ok(moved === 0 || moved === 1, `a column at a time (${moved})`);
		}
		const letters = [...new Set(steps.map((step) => step.frame.letters))];
		assert.deepEqual(letters, [0, 1, 2, 3, 4]);
		assert.equal(ROAM_LETTERS.length, 4);
	});

	it("end on the frame reduced motion shows", () => {
		const last = introSteps().at(-1)!.frame;
		const final = finalFrame();
		assert.deepEqual(keys(last.cells), keys(final.cells));
		assert.deepEqual([...last.cells.values()], [...final.cells.values()]);
		assert.equal(last.letters, ROAM_LETTERS.length);
	});
});

describe("the lockup", () => {
	it("centers the symbol and its lettering on the board, the symbol moved whole columns", () => {
		const { shift, x } = lockup();
		assert.ok(Number.isInteger(shift) && shift < 0);
		const left = Math.min(...points(finalFrame().cells).map(([, column]) => column));
		// The lettering's width in cells: 2393.2 lockup units, 140 to a cell.
		const right = x + 2393.2 / 140;
		assert.ok(Math.abs(left - (BOARD_W - right)) <= 1, `margins ${left} and ${BOARD_W - right}`);
		assert.ok(x > left + 4, "the lettering right of the symbol");
	});
});
