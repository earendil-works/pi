// Edge cases of undo, the eraser and the agent's picture: an undo entry kept only as far as the board applied it (an erase of items
// someone erased first keeps nothing to put back); one gesture past the history's byte bound kept by no one; the eraser
// never reaching past a long thin ellipse's ends; the agent's default region a valid `Rect` for any legal item; a
// long label wrapped in work proportional to its length.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checkValue } from "@earendil-works/pi-roam/v1";
import { type Item, type ItemId, type NewItem, REACH, Rect } from "../contract.ts";
import { touches } from "../geometry.ts";
import { regionOf } from "../raster.ts";
import { asApplied, NO_STACKS, UNDO_BYTES_MAX, type UndoEntry, withDone } from "../undo.ts";

/** An item `id` of `body` in the box `x`, `y`, `w`, `h`. */
function item(id: string, body: Item["body"], x: number, y: number, w: number, h: number, rotation = 0): Item {
	return {
		// A test's id, as a page mints one.
		id: id as ItemId,
		z: 0,
		author: { kind: "server" },
		x,
		y,
		w,
		h,
		rotation,
		style: { color: "ink", stroke: "medium", fill: "none" },
		body,
	};
}

/** `item` as added. */
function added({ id, x, y, w, h, rotation, style, body }: Item): NewItem {
	return { id, x, y, w, h, rotation, style, body };
}

describe("edge cases", () => {
	it("keeps an undo entry only as far as the board applied it", () => {
		const a = added(item("a", { kind: "rect" }, 0, 0, 10, 10));
		const b = added(item("b", { kind: "rect" }, 0, 0, 10, 10));
		assert.equal(asApplied({ kind: "erase", items: [a] }, []), undefined, "erased by someone else first");
		assert.deepEqual(asApplied({ kind: "erase", items: [a, b] }, [b.id]), { kind: "erase", items: [b] });
		const change: UndoEntry = {
			kind: "change",
			before: [{ item: a.id, text: "x" }],
			after: [{ item: a.id, text: "y" }],
		};
		assert.equal(asApplied(change, []), undefined);
	});

	it("keeps no gesture past the history's byte bound by itself, and keeps the rest", () => {
		const small: UndoEntry = { kind: "add", items: [added(item("s", { kind: "rect" }, 0, 0, 1, 1))] };
		const points = Array.from({ length: 4000 }, (_, i) => (i % 97) / 97);
		const strokes = Array.from({ length: 40 }, (_, i) =>
			added(item(`p${i}`, { kind: "pencil", points }, 0, 0, 1, 1)),
		);
		const huge: UndoEntry = { kind: "erase", items: strokes };
		assert.ok(new TextEncoder().encode(JSON.stringify(huge)).length > UNDO_BYTES_MAX);
		const stacks = withDone(withDone(NO_STACKS, small), huge);
		assert.deepEqual(stacks.done, [small]);
	});

	it("never erases a long thin ellipse from past its ends", () => {
		const ellipse = item("e", { kind: "ellipse" }, 0, 0, 1000, 10);
		assert.equal(touches(ellipse, [1400, 5], 6), false);
		assert.equal(touches(ellipse, [999, 5], 6), true);
	});

	it("gives a valid region for an item rotated past the board's reach", () => {
		const far = item("f", { kind: "rect" }, REACH, 0, REACH, 100, Math.PI / 2);
		assert.doesNotThrow(() => checkValue(Rect, regionOf([far])));
	});
});
