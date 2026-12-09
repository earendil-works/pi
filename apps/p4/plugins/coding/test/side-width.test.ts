// The side pane's width on the device (`side-width.ts`): the default where nothing is stored; a stored width read back
// within its bounds, anything else (out of bounds, no number, a refusing storage) as the default; a width written under
// the plugin's own key, kept within the bounds; a refusing storage keeps nothing and throws nothing.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	clampSideWidth,
	readSideWidth,
	SIDE_MAX,
	SIDE_MIN,
	SIDE_WIDTH,
	SIDE_WIDTH_KEY,
	type WidthStorage,
	writeSideWidth,
} from "../side-width.ts";

/** A storage over `records`. */
function storageOf(records: Map<string, string>): WidthStorage {
	return {
		getItem: (key) => records.get(key) ?? null,
		setItem: (key, value) => {
			records.set(key, value);
		},
	};
}

/** A storage that refuses every call (a private window, a sandboxed frame). */
const REFUSING: WidthStorage = {
	getItem: () => {
		throw new Error("refused");
	},
	setItem: () => {
		throw new Error("refused");
	},
};

describe("the side pane's width", () => {
	it("reads the default where nothing is stored, and where the page has no storage", () => {
		assert.equal(readSideWidth(storageOf(new Map())), SIDE_WIDTH);
		assert.equal(readSideWidth(undefined), SIDE_WIDTH);
	});

	it("reads a stored width within its bounds, anything else as the default", () => {
		assert.equal(SIDE_WIDTH_KEY, "pi.coding.side-width");
		for (const [stored, read] of [
			["0.55", 0.55],
			[String(SIDE_MIN), SIDE_MIN],
			["0.9", SIDE_WIDTH],
			["0.1", SIDE_WIDTH],
			["wide", SIDE_WIDTH],
			["", SIDE_WIDTH],
		] as const)
			assert.equal(readSideWidth(storageOf(new Map([[SIDE_WIDTH_KEY, stored]]))), read, stored);
		assert.equal(readSideWidth(REFUSING), SIDE_WIDTH);
	});

	it("writes a width under its key, and a refusing storage keeps nothing and throws nothing", () => {
		const records = new Map<string, string>();
		writeSideWidth(storageOf(records), 0.3);
		assert.equal(records.get(SIDE_WIDTH_KEY), "0.3");
		writeSideWidth(REFUSING, 0.3);
	});

	it("keeps a width within its bounds, to a hundredth", () => {
		assert.equal(clampSideWidth(0.9), SIDE_MAX);
		assert.equal(clampSideWidth(0.1), SIDE_MIN);
		assert.equal(clampSideWidth(0.4 + 0.05), 0.45);
	});
});
