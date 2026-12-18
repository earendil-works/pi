// The Pi Roam intro's drawing (`intro-blocks.ts`): the assembly lasts about 2.2 seconds; each piece starts off the
// logo, in a corner, clockwise from the bottom left, and lands where pi.dev's logo has it; the bottom row flashes and
// clears into the word "Pi" in ink, which then takes the Pi symbol's colors on the symbol's cells; the stage is today's
// place, as wide as the area allows up to 820 px and centred in the view's top 70 %. The smooth assembly (the building
// logo's) starts empty, glides its pieces through fractional cells, and ends on the lockup centred on the board, "ROAM"
// whole, which stays; painting cells paints them as the same blocks would, the falling pieces in the Pi logo's four
// colors with a light bevel.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	assembly,
	BOARD_H,
	BOARD_W,
	type Cells,
	cellsAt,
	finalMoment,
	lockup,
	momentAt,
	type Palette,
	paintBlocks,
	paintCells,
	ROAM_LETTERS,
	SYMBOL,
	SYMBOL_CELLS,
	SYMBOL_LEFT,
	SYMBOL_TOP,
	smoothAssembly,
	stageOf,
} from "../intro-blocks.ts";

/** The [row, column] of every cell. */
const points = (cells: Cells) => [...cells.keys()].map((key) => key.split(":").map(Number) as [number, number]);

describe("the assembly", () => {
	it("takes its colors after about 2.2 seconds, its frames in time order", () => {
		const { frames, colored } = assembly();
		assert.ok(colored > 2000 && colored < 2400, `${colored} ms`);
		for (let i = 1; i < frames.length; i++) assert.ok(frames[i]!.at > frames[i - 1]!.at, "in time order");
		assert.equal(frames.at(-1)!.at, colored);
	});

	it("brings each piece in from a corner, clockwise from the bottom left, in the logo's colors", () => {
		const { frames } = assembly();
		const corner = (color: string) => {
			const frame = frames.find((each) => [...each.cells.values()].includes(color as never));
			assert.ok(frame !== undefined, `${color} shows`);
			const mine = points(frame.cells).filter(([y, x]) => frame.cells.get(`${y}:${x}`) === color);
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

	it("flashes the bottom row before it clears into the word in ink", () => {
		const { frames } = assembly();
		assert.ok(frames.some((frame) => [...frame.cells.values()].includes("flash")));
		const firstWord = frames.find((frame) => frame.cells.size === 10);
		assert.ok(firstWord !== undefined, "the word, ten cells, settles");
		assert.ok([...firstWord.cells.values()].every((color) => color === "ink"));
	});

	it("ends on the symbol in its colors on the symbol's cells, which shows from then on", () => {
		const { frames, colored } = assembly();
		assert.equal(frames.at(-1)!.cells, SYMBOL_CELLS);
		const expected = SYMBOL.map(([row, column, color]) => `${row + SYMBOL_TOP}:${column + SYMBOL_LEFT}=${color}`);
		assert.deepEqual([...SYMBOL_CELLS].map(([key, color]) => `${key}=${color}`).sort(), expected.sort());
		assert.equal(cellsAt(frames, colored), SYMBOL_CELLS);
		assert.equal(cellsAt(frames, colored + 10_000), SYMBOL_CELLS);
		assert.equal(cellsAt(frames, -1).size, 0, "nothing before it starts");
		assert.notEqual(cellsAt(frames, colored - 1), SYMBOL_CELLS, "the ink word just before");
	});
});

describe("the stage", () => {
	it("is as wide as the area allows up to 820 px, centred across it and in the view's top 70 %", () => {
		const desktop = stageOf(1440, 900);
		assert.equal(desktop.cell, 820 / BOARD_W);
		assert.equal(desktop.left, (1440 - 820) / 2);
		assert.equal(desktop.top, (0.7 * 900 - BOARD_H * desktop.cell) / 2);
		const phone = stageOf(390, 844);
		assert.equal(phone.cell, 15);
		assert.equal(phone.left, 0);
		assert.equal(phone.top, (0.7 * 844 - BOARD_H * 15) / 2);
		assert.equal(stageOf(1440, 600).top, 0, "from the top once the board is taller");
	});
});

describe("the smooth assembly", () => {
	it("starts empty, glides its pieces through fractional cells and ends on the centred lockup, which stays", () => {
		const smooth = smoothAssembly();
		const total = smooth.stretches.reduce((sum, stretch) => sum + stretch.ms, 0);
		assert.ok(total > 3000 && total < 3600, `about 3.3 seconds (${total})`);
		assert.deepEqual(momentAt(smooth, 0), { blocks: [], letters: 0 });
		const gliding = Array.from({ length: 40 }, (_, i) => momentAt(smooth, i * 20)?.blocks ?? []).flat();
		assert.ok(
			gliding.some((block) => !Number.isInteger(block.x) || !Number.isInteger(block.y)),
			"a block between cells",
		);
		assert.equal(momentAt(smooth, total), undefined, "ended");
		const last = momentAt(smooth, total - 1);
		const final = finalMoment();
		assert.deepEqual(last?.blocks, final.blocks, "its last moment is the lockup");
		assert.equal(final.letters, ROAM_LETTERS.length, "the lettering whole");
		const { shift } = lockup();
		const expected = SYMBOL.map(([row, column, color]) => ({
			y: row + SYMBOL_TOP,
			x: column + SYMBOL_LEFT + shift,
			color,
		}));
		assert.deepEqual(final.blocks, expected, "the symbol moved whole columns left");
		assert.ok(shift < 0);
		// Centred: the board's margins left of the symbol and right of the lettering differ by under a column.
		const right = BOARD_W - (lockup().x + 2393.2 / 140);
		assert.ok(Math.abs(SYMBOL_LEFT + shift - right) <= 1, "centred on the board");
	});
});

describe("painting", () => {
	it("paints cells as the same blocks at whole cells", () => {
		const grid = { left: 3.4, top: 1.6, cell: 7.3 };
		const palette = { ink: "#111", coral: "#f00", blue: "#00f", yellow: "#ff0" };
		const { frames } = assembly();
		const cells = cellsAt(frames, 600);
		const blocks = [...cells].map(([key, color]) => {
			const [y = 0, x = 0] = key.split(":").map(Number);
			return { y, x, color };
		});
		const [fromCells, fromBlocks] = [recorder(), recorder()];
		paintCells(fromCells.ctx, cells, grid, palette);
		paintBlocks(fromBlocks.ctx, blocks, grid, palette);
		assert.ok(fromCells.calls.length > 0);
		assert.deepEqual(fromCells.calls, fromBlocks.calls);
	});

	it("paints the falling pieces' faces in the Pi logo's four colors, their bevels a light shade", () => {
		const grid = { left: 0, top: 0, cell: 10 };
		const palette: Palette = { ink: "#111", blue: "#00f", coral: "#f00", yellow: "#ff0", calamine: "#0ff" };
		const face = (color: "cyan" | "red" | "green" | "orange", given: Palette = palette) => {
			const { calls, ctx } = recorder();
			paintCells(ctx, new Map([["0:0", color]]), grid, given);
			assert.ok(calls.every((call) => !call.startsWith("#000000") || Number(call.split(/[@:]/)[1]) <= 0.35));
			return calls[0];
		};
		assert.deepEqual(
			(["cyan", "red", "orange", "green"] as const).map((color) => face(color)),
			["#00f@1:0,0,10,10", "#f00@1:0,0,10,10", "#ff0@1:0,0,10,10", "#0ff@1:0,0,10,10"],
		);
		const { calamine: _, ...three } = palette;
		assert.equal(face("green", three), "#00f@1:0,0,10,10", "the symbol's blue without the fourth");
	});
});

/** A 2D context recording each fill with its style and alpha. */
function recorder() {
	const calls: string[] = [];
	const ctx = {
		fillStyle: "",
		globalAlpha: 1,
		fillRect(x: number, y: number, w: number, h: number) {
			calls.push(`${this.fillStyle}@${this.globalAlpha}:${x},${y},${w},${h}`);
		},
	};
	// SAFETY: painting uses only fillStyle, globalAlpha and fillRect.
	return { calls, ctx: ctx as unknown as CanvasRenderingContext2D };
}
