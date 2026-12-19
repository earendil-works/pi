// The reader's gesture on the list (`list/gesture.ts`): a finger or the mouse down holds the list's writes; lifted after
// a scroll its momentum runs in a tail that settles once no scroll came for `SETTLE_MS`, also with the list still
// moving it stays open; a tap (a lift with no scroll since the press) settles at once; a wheel step opens a tail.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ScrollGesture, SETTLE_MS } from "../list/gesture.ts";

/** A gesture, how often it settled, and whether its list moves (`moving`). */
type Probe = { readonly gesture: ScrollGesture; readonly settled: () => number; moving: boolean };

/** A gesture whose settlings are counted, and whose list moves while `moving` says so. */
function gesture(): Probe {
	let settled = 0;
	const state = { moving: false };
	return {
		gesture: new ScrollGesture(
			() => {
				settled += 1;
			},
			() => state.moving,
		),
		settled: () => settled,
		get moving() {
			return state.moving;
		},
		set moving(value: boolean) {
			state.moving = value;
		},
	};
}

/** Waits `ms` milliseconds. */
const after = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("the reader's gesture on the list", () => {
	it("settles a tap at once: no momentum follows a lift without a scroll", () => {
		const g = gesture();
		g.gesture.press();
		assert.equal(g.gesture.active, true, "a finger down holds the writes");
		g.gesture.lift();
		assert.equal(g.gesture.active, false);
		assert.equal(g.settled(), 1);
	});

	it("lifted after a scroll, settles once no scroll came for a while", async () => {
		const g = gesture();
		g.gesture.press();
		g.gesture.scrolled();
		g.gesture.lift();
		assert.equal(g.gesture.active, true, "the momentum's tail");
		await after(SETTLE_MS / 2);
		g.gesture.scrolled();
		await after(SETTLE_MS * 0.75);
		assert.equal(g.settled(), 0, "a scroll in the tail keeps it open");
		await after(SETTLE_MS);
		assert.equal(g.gesture.active, false);
		assert.equal(g.settled(), 1);
		g.gesture.dispose();
	});

	it("keeps the tail open while the list still moves, and settles a wheel step's", async () => {
		const g = gesture();
		g.gesture.wheel();
		g.moving = true;
		await after(SETTLE_MS * 1.5);
		assert.equal(g.gesture.active, true, "a slow fling's end, under a pixel per event");
		g.moving = false;
		await after(SETTLE_MS * 1.5);
		assert.equal(g.gesture.active, false);
		assert.equal(g.settled(), 1);
		g.gesture.dispose();
	});
});
