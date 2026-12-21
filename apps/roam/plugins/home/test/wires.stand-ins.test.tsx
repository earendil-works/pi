// The ask's line (`MapWires`) set while the parts it joins still rise, as after a skipped intro: once their arrivals
// end it is set again from where they settled, so it starts at the tile's bottom and ends at the slot's top.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { MapWires } from "../wires.tsx";

/** `element` answers `box` (a jsdom lays nothing out). */
function at(element: Element, box: () => { left: number; top: number; width: number; height: number }): void {
	Object.defineProperty(element, "getBoundingClientRect", {
		value: () => {
			const { left, top, width, height } = box();
			return { x: left, y: top, left, top, width, height, right: left + width, bottom: top + height };
		},
	});
}

describe("the ask's line", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("is set again from where the tile and the slot settled once their arrivals end", async () => {
		page = await pageStandIns({}, context);
		// Reduced motion, so the line isn't drawn in (jsdom has no path lengths); it is set all the same.
		Object.defineProperty(window, "matchMedia", { value: () => ({ matches: true }), configurable: true });
		// A rise is a transform: no resize tells the line.
		Object.defineProperty(window, "ResizeObserver", {
			value: class {
				observe() {}
				disconnect() {}
			},
			configurable: true,
		});
		const map = document.createElement("div");
		const tile = document.createElement("div");
		tile.dataset.appTile = "coding";
		const slot = document.createElement("div");
		slot.dataset.slot = "";
		map.append(tile, slot);
		document.body.append(map);
		// Both still 8 px down, mid-rise, until their arrival ends.
		let rising = 8;
		let end: () => void = () => undefined;
		const arrival = {
			finished: new Promise<void>((resolve) => {
				end = resolve;
			}),
			effect: { getComputedTiming: () => ({ endTime: 450 }) },
		};
		Object.defineProperty(map, "getAnimations", { value: () => (rising === 0 ? [] : [arrival]) });
		at(map, () => ({ left: 0, top: 0, width: 400, height: 300 }));
		at(tile, () => ({ left: 0, top: rising, width: 100, height: 100 }));
		at(slot, () => ({ left: 0, top: 150 + rising, width: 100, height: 40 }));
		page.render(<MapWires ask="coding" live={[]} mapRef={{ current: map }} />);
		const ask = () => document.querySelector('[data-wire="ask"]')?.getAttribute("d");
		await waitFor(() => assert.equal(ask(), "M50,108 V158"));
		// The page settles (its first renders) while the parts still rise.
		await new Promise((resolve) => setTimeout(resolve, 200));
		assert.equal(ask(), "M50,108 V158");
		rising = 0;
		end();
		await waitFor(() => assert.equal(ask(), "M50,100 V150"));
	});
});
