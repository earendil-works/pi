// The ask's line (`MapWires`) set while the parts it joins still rise, as after a skipped intro: once their arrivals
// end it is set again from where they settled, so it starts at the tile's bottom and ends at the slot's top. With
// tiles under the asking one (the apps wrap two across), it runs down the gutter beside it and crosses none of them.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { MapWires } from "../wires.tsx";

/** `element` answers `box`, whatever it is laid out as. */
function at(element: Element, box: () => { left: number; top: number; width: number; height: number }): void {
	Object.defineProperty(element, "getBoundingClientRect", {
		value: () => {
			const { left, top, width, height } = box();
			return { x: left, y: top, left, top, width, height, right: left + width, bottom: top + height };
		},
	});
}

describe("the ask's line", () => {
	let page: ComponentPage | undefined;

	it("is set again from where the tile and the slot settled once their arrivals end", async () => {
		page = await componentPage({ builtIns: [] });
		// Reduced motion, so the line isn't drawn in; it is set all the same.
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

	it("runs down the gutter past the tiles under its tile", async () => {
		page = await componentPage({ builtIns: [] });
		Object.defineProperty(window, "matchMedia", { value: () => ({ matches: true }), configurable: true });
		const map = document.createElement("div");
		const grid = document.createElement("div");
		grid.dataset.homeTiles = "";
		grid.style.cssText = "display: grid; row-gap: 20px; column-gap: 20px";
		const coding = document.createElement("div");
		coding.dataset.appTile = "coding";
		// The third app, wrapped under Coding.
		const under = document.createElement("div");
		const slot = document.createElement("div");
		slot.dataset.slot = "";
		grid.append(coding, under);
		map.append(grid, slot);
		document.body.append(map);
		at(map, () => ({ left: 0, top: 0, width: 400, height: 400 }));
		at(grid, () => ({ left: 0, top: 0, width: 400, height: 260 }));
		at(coding, () => ({ left: 0, top: 0, width: 190, height: 120 }));
		at(under, () => ({ left: 0, top: 140, width: 190, height: 120 }));
		at(slot, () => ({ left: 260, top: 300, width: 40, height: 40 }));
		page.render(<MapWires ask="coding" live={[]} mapRef={{ current: map }} />);
		const ask = () => document.querySelector('[data-wire="ask"]')?.getAttribute("d");
		// Down into the row gap (y 130), across to the gutter (x 200), down past the tiles to half way to the slot
		// (y 280), across to the slot's middle (x 280) and down into it.
		await waitFor(() =>
			assert.equal(
				ask(),
				"M95,120 V125 Q95,130 100,130 H194 Q200,130 200,136 V274 Q200,280 206,280 H274 Q280,280 280,286 V300",
			),
		);
	});
});
