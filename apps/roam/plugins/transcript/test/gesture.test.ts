// The reader's gesture on the list (`list/gesture.ts`): a finger or the mouse down holds the list's writes; lifted after
// a scroll its momentum runs in a tail that settles once no scroll came for `SETTLE_MS` and two frames after it, also
// with the list still moving it stays open; a timer or a frame held back by a long task waits again; a tap (a lift with
// no scroll since the press) settles at once, a quick flick (a finger that moved, lifted before its first scroll) does
// not; a wheel step opens a tail.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ScrollGesture, SETTLE_MS } from "../list/gesture.ts";

/**
 * A gesture, how often it settled, whether its list moves (`moving`), its frames (each held until `frame()` runs the
 * ones asked for so far) and its time (`time`, moved by the test: a long task is time passing while nothing runs).
 */
type Probe = {
	readonly gesture: ScrollGesture;
	readonly settled: () => number;
	readonly frame: () => void;
	moving: boolean;
	time: number;
};

/** A gesture whose settlings are counted, whose list moves while `moving` says so, and whose frames the test runs. */
function gesture(): Probe {
	let settled = 0;
	const frames = new Set<() => void>();
	const probe: Probe = {
		gesture: new ScrollGesture(
			() => {
				settled += 1;
			},
			() => probe.moving,
			{
				frame: (callback) => {
					frames.add(callback);
					return () => frames.delete(callback);
				},
				now: () => probe.time,
			},
		),
		settled: () => settled,
		frame: () => {
			const due = [...frames];
			frames.clear();
			for (const callback of due) callback();
		},
		moving: false,
		time: 0,
	};
	return probe;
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

	// iOS: a flick of 30 ms lifts before the list's first scroll event. Taken for a tap, its whole glide counted as rest.
	it("a finger that moved is no tap: lifted before any scroll, its glide holds the writes until it settles", async () => {
		const g = gesture();
		g.gesture.press();
		g.gesture.dragged();
		g.gesture.lift();
		assert.equal(g.gesture.active, true, "the glide coming up is the reader's");
		assert.equal(g.settled(), 0);
		g.gesture.scrolled();
		await after(SETTLE_MS + 20);
		g.frame();
		g.frame();
		assert.equal(g.settled(), 1, "settled once the glide ended");
	});

	it("lifted after a scroll, settles once no scroll came for a while and two frames passed", async () => {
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
		assert.equal(g.gesture.active, true, "two frames confirm it");
		g.frame();
		g.frame();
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
		g.frame();
		g.frame();
		assert.equal(g.gesture.active, false);
		assert.equal(g.settled(), 1);
		g.gesture.dispose();
	});

	it("keeps the tail open for a scroll heard in the frames after it, and settles once they pass without one", async () => {
		const g = gesture();
		g.gesture.wheel();
		await after(SETTLE_MS * 1.5);
		g.frame();
		g.gesture.scrolled();
		g.frame();
		assert.equal(g.gesture.active, true, "the fling still runs");
		await after(SETTLE_MS * 1.5);
		g.frame();
		g.frame();
		assert.equal(g.gesture.active, false);
		assert.equal(g.settled(), 1);
		g.gesture.dispose();
	});

	// Safari, its main thread busy drawing an earlier page: the timer and both frames ran right after the long task,
	// before the input held back meanwhile; the fling was taken for over, and the correction written under it undone
	// by the scroll's next step (the rows jumped by it and back).
	it("waits again after a timer or a frame a long task held back", async () => {
		const g = gesture();
		g.gesture.wheel();
		g.time += SETTLE_MS * 3;
		await after(SETTLE_MS * 1.5);
		g.frame();
		assert.equal(g.gesture.active, true, "a late timer waits again");
		await after(SETTLE_MS * 1.5);
		g.time += SETTLE_MS * 3;
		g.frame();
		g.frame();
		assert.equal(g.gesture.active, true, "a late frame waits again");
		await after(SETTLE_MS * 1.5);
		g.frame();
		g.frame();
		assert.equal(g.gesture.active, false);
		assert.equal(g.settled(), 1);
		g.gesture.dispose();
	});

	// At 15 fps every frame looks held back, even with no scroll: the list kept a long transcript drawn forever.
	it("settles after a quiet second even when every frame takes 67 ms", (t) => {
		t.mock.timers.enable({ apis: ["setTimeout"] });
		const g = gesture();
		const advance = (ms: number) => {
			g.time += ms;
			t.mock.timers.tick(ms);
		};
		g.gesture.wheel();
		while (g.time < 1000) {
			advance(SETTLE_MS);
			advance(67);
			g.frame();
		}
		assert.equal(g.settled(), 0, "even a slow page owes a second frame");
		advance(67);
		g.frame();
		assert.equal(g.settled(), 1);
		assert.equal(g.gesture.active, false);
	});

	it("leaves no frame asked for once disposed", async () => {
		const g = gesture();
		g.gesture.wheel();
		await after(SETTLE_MS * 1.5);
		g.gesture.dispose();
		g.frame();
		assert.equal(g.settled(), 0);
	});
});
