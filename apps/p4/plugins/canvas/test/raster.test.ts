// The board's picture for the agent (`raster.ts`): a frame fits a region within the picture's longest side and
// enlarges a small one at most twice; a region covers the items' rotated boxes with a margin, a default for an empty
// board, within the board's reach; a picture's work is bounded (a diagonal costs its band; past the budget the rest is
// left out and counted); an outlined shape leaves its inside white, a tinted one is light, a solid one its colour; a rotated item is
// drawn where its rotation puts it; text draws ink; the grid is light.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Item, ItemBody, ItemId } from "../contract.ts";
import { frameOf, PICTURE_SIDE_MAX, type Raster, regionOf, render } from "../raster.ts";

/** An item of `body` in the box `x`, `y`, `w`, `h`. */
function item(body: ItemBody, x: number, y: number, w: number, h: number, extra: Partial<Item> = {}): Item {
	return {
		// A test's id, as a page mints one.
		id: "i" as ItemId,
		z: 0,
		author: { kind: "server" },
		x,
		y,
		w,
		h,
		rotation: 0,
		style: { color: "ink", stroke: "medium", fill: "none" },
		body,
		...extra,
	};
}

/** Pixel (`x`, `y`)'s colour. */
function at({ width, pixels }: Raster, x: number, y: number): [number, number, number] {
	const i = (y * width + x) * 3;
	return [pixels[i]!, pixels[i + 1]!, pixels[i + 2]!];
}

/** Whether a colour is the ink's, near enough (anti-aliasing aside). */
const inky = ([r, g, b]: number[]) => r! < 80 && g! < 80 && b! < 80;

describe("a picture's frame and region", () => {
	it("fit the longest side, a small region enlarged at most twice", () => {
		assert.equal(frameOf({ x: 0, y: 0, w: 3200, h: 100 }).scale, PICTURE_SIDE_MAX / 3200);
		assert.equal(frameOf({ x: 0, y: 0, w: 100, h: 50 }).scale, 2);
	});

	it("cover the items' rotated boxes with a margin, and a default for an empty board", () => {
		const region = regionOf([item({ kind: "rect" }, 0, 0, 100, 100, { rotation: Math.PI / 4 })]);
		assert.ok(region.x < -20 && region.w > 141 + 80, "the diagonal and the margin");
		assert.deepEqual(regionOf([]), { x: 0, y: 0, w: 800, h: 600 });
		const edge = regionOf([item({ kind: "rect" }, -1_000_000, 999_990, 10, 10)]);
		assert.ok(edge.x >= -1_000_000 && edge.y + edge.h <= 1_000_000, "within the board's reach");
	});
});

describe("a picture's work budget", () => {
	it("leaves out the items past `WORK_MAX` blended pixels, and says how many", () => {
		const solid = { color: "ink", stroke: "thin", fill: "solid" } as const;
		const covering = Array.from({ length: 200 }, () => item({ kind: "rect" }, 0, 0, 1600, 1600, { style: solid }));
		const picture = render(covering, { region: { x: 0, y: 0, w: 1600, h: 1600 }, scale: 1 });
		assert.ok(picture.left > 0 && picture.left < 200, `${picture.left} left out`);
	});

	it("draws a diagonal across the picture at the cost of its band, not its box", () => {
		const line: ItemBody = { kind: "line", x1: 0, y1: 0, x2: 1, y2: 1, arrow: "none" };
		const lines = Array.from({ length: 500 }, () => item(line, 0, 0, 1600, 1600));
		assert.equal(render(lines, { region: { x: 0, y: 0, w: 1600, h: 1600 }, scale: 1 }).left, 0);
	});
});

describe("a picture's items", () => {
	const frame = { region: { x: 0, y: 0, w: 100, h: 100 }, scale: 1 };

	it("draw an outlined shape with its inside white, a tinted one light, a solid one its colour", () => {
		const outlined = render([item({ kind: "rect" }, 10, 10, 80, 80)], frame);
		assert.ok(inky(at(outlined, 10, 50)), "the outline");
		assert.deepEqual(at(outlined, 50, 50), [255, 255, 255]);
		const tinted = render(
			[item({ kind: "rect" }, 10, 10, 80, 80, { style: { color: "ink", stroke: "thin", fill: "tint" } })],
			frame,
		);
		const [r] = at(tinted, 50, 50);
		assert.ok(r > 150 && r < 255, `a light tint, ${r}`);
		const solid = render(
			[item({ kind: "ellipse" }, 10, 10, 80, 80, { style: { color: "ink", stroke: "thin", fill: "solid" } })],
			frame,
		);
		assert.ok(inky(at(solid, 50, 50)));
	});

	it("draw a rotated item where its rotation puts it", () => {
		// A thin horizontal line through the box's middle, turned a quarter: vertical.
		const line: ItemBody = { kind: "line", x1: 0, y1: 0.5, x2: 1, y2: 0.5, arrow: "none" };
		const picture = render([item(line, 20, 20, 60, 60, { rotation: Math.PI / 2 })], frame);
		assert.ok(inky(at(picture, 50, 25)) && inky(at(picture, 50, 75)), "vertical");
		assert.ok(!inky(at(picture, 25, 50)), "not horizontal");
	});

	it("draw text in ink, and the grid light", () => {
		const picture = render([item({ kind: "text", text: "HELLO", size: 40 }, 0, 20, 100, 40)], frame);
		let ink = 0;
		for (let y = 20; y < 60; y++) for (let x = 0; x < 100; x++) if (inky(at(picture, x, y))) ink++;
		assert.ok(ink > 30, `the letters, ${ink} pixels`);
		const empty = render([], { region: { x: 0, y: 0, w: 400, h: 400 }, scale: 1 });
		const grid = at(empty, 100, 300);
		assert.ok(grid[0] > 200 && grid[0] < 255, "a light grid line at x = 100");
	});
});
