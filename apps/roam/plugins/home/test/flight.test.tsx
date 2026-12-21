// Where a provider's mark sets off for the slot (`flight.ts`: `flightStart`, `onScreen`) on the page stand-ins'
// window: the mark as it is drawn now while it is on screen, else the middle of where the choice is, else the landing
// box itself; never the empty box at the page's corner a mark gone from the page has (its card drawn anew, folded away,
// scrolled out). jsdom lays nothing out, so each element's box is set by hand. Each case opens a page of its own: in a
// group of stand-in files the process's window is the one the file before closed, whose computed style is empty.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { flightStart, onScreen } from "../flight.ts";

/** A box as `getBoundingClientRect` answers it. */
function rect(left: number, top: number, width: number, height: number): DOMRect {
	return {
		x: left,
		y: top,
		left,
		top,
		width,
		height,
		right: left + width,
		bottom: top + height,
		toJSON: () => ({}),
	};
}

/** An element in the page at `box` (or out of it, `attached` false: a mark whose card was drawn anew). */
function element(box: DOMRect, attached = true): HTMLElement {
	const made = document.createElement("span");
	Object.defineProperty(made, "getBoundingClientRect", { value: () => box });
	if (attached) document.body.append(made);
	return made;
}

/** The slot's landing box: where the mark ends. */
const TO = { left: 600, top: 300, width: 40, height: 40 };

describe("the mark's flight's start", () => {
	let page: PageStandIns;

	beforeEach(async () => {
		page = await pageStandIns({}, context);
	});

	afterEach(() => page.close(context));

	it("sets off from the mark on screen, the first of those given", () => {
		const gone = element(rect(0, 0, 0, 0), false);
		const card = element(rect(700, 120, 32, 32));
		assert.deepEqual(flightStart([gone, card], null, TO), { left: 700, top: 120, width: 32, height: 32 });
	});

	it("sets off from the middle of the choice when the mark is gone, hidden or scrolled out, never the corner", () => {
		const area = element(rect(680, 100, 400, 500));
		const middle = { left: 680 + 200 - 20, top: 100 + 250 - 20, width: 40, height: 40 };
		const gone = element(rect(0, 0, 0, 0), false);
		const below = element(rect(700, innerHeight + 50, 32, 32));
		const hidden = element(rect(700, 120, 32, 32));
		hidden.style.visibility = "hidden";
		for (const mark of [gone, below, hidden]) {
			assert.equal(onScreen(mark), false);
			assert.deepEqual(flightStart([mark, null], area, TO), middle);
		}
	});

	it("stays at the landing box when neither the mark nor the choice is on screen", () => {
		const gone = element(rect(0, 0, 0, 0), false);
		assert.deepEqual(flightStart([gone], null, TO), TO);
		assert.deepEqual(flightStart([gone], element(rect(0, 0, 0, 0), false), TO), TO);
	});
});
