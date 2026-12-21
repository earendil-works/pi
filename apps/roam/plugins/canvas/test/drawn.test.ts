// Items as the agents draw and read them (`drawn.ts`): a line's and a stroke's board coordinates become a box with
// positions in units of it (0 along a side with no length); a shape keeps its box; a look's fields default to ink,
// medium, no fill; a text's box fits its words; an item reads back compact, a stroke's points counted.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Item } from "../contract.ts";
import { newItemOf, shownOf } from "../drawn.ts";

describe("an item as the agents draw it", () => {
	it("makes a line's and a stroke's board coordinates a box with positions in units of it", () => {
		const line = newItemOf({ kind: "line", x1: 100, y1: 50, x2: 300, y2: 50, arrow: "end" });
		assert.deepEqual([line.x, line.y, line.w, line.h], [100, 50, 200, 0]);
		assert.deepEqual(line.body, { kind: "line", x1: 0, y1: 0, x2: 1, y2: 0, arrow: "end" });
		const stroke = newItemOf({ kind: "pencil", points: [0, 0, 10, 20, 20, 10] });
		assert.deepEqual([stroke.x, stroke.y, stroke.w, stroke.h], [0, 0, 20, 20]);
		assert.deepEqual(stroke.body, { kind: "pencil", points: [0, 0, 0.5, 1, 1, 0.5] });
	});

	it("keeps a shape's box, defaults its look, and fits a text's box to its words", () => {
		const box = newItemOf({ kind: "rect", x: 1, y: 2, w: 3, h: 4 });
		assert.deepEqual(
			[box.x, box.y, box.w, box.h, box.rotation, box.style],
			[1, 2, 3, 4, 0, { color: "ink", stroke: "medium", fill: "none" }],
		);
		const short = newItemOf({ kind: "text", x: 0, y: 0, text: "Hi", size: 20 });
		const long = newItemOf({ kind: "text", x: 0, y: 0, text: "Hello there", size: 20 });
		assert.ok(long.w > short.w && short.h === long.h, "one line, as wide as its words");
		const wrapped = newItemOf({ kind: "text", x: 0, y: 0, text: "Hello there friend", size: 20, width: 60 });
		assert.ok(wrapped.h > short.h, "wrapped at its width");
	});
});

describe("an item as the agents read it", () => {
	it("is compact: a stroke's points counted, numbers to a tenth", () => {
		const item = {
			...newItemOf({ kind: "pencil", points: [0.04, 0, 10, 20] }),
			z: 0,
			author: { kind: "server" },
		} as Item;
		const shown = shownOf(item);
		assert.deepEqual([shown.kind, shown.points, shown.x], ["pencil", 2, 0]);
	});
});
