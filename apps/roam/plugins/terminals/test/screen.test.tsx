// A terminal's screen in the DOM (`screen.ts`) in a page: a row reported changed is drawn again only
// when its cells differ from what it shows (its boxes stay the same elements otherwise), a soft wrap is marked either
// way, and a new cell width or an emptied screen draws every row again.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { Cell, Frame, VtTerminal } from "../ghostty.ts";
import "@earendil-works/pi-roam/v1/testing/component";
import { Screen } from "../screen.ts";

/** A row of plain cells spelling `text`. */
const cells = (text: string): Cell[] => [...text].map((char) => ({ text: char, width: 1, fg: -1, bg: -1, flags: 0 }));

/** A frame of `rows` rows in which `changed` changed. */
const frame = (rows: number, changed: Frame["changed"]): Frame => ({
	dirty: "partial",
	cols: 3,
	rows,
	foreground: 0xffffff,
	background: 0,
	changed,
});

/** What `Screen.draw` reads of a terminal besides the frame: its scrollbar, at the bottom. */
const vt = { scrollbar: () => ({ total: 2, offset: 0, length: 2 }) } as unknown as VtTerminal;

describe("drawing rows", () => {
	let content: HTMLElement;
	let screen: Screen;

	beforeEach(() => {
		content = document.createElement("div");
		document.body.append(content);
		screen = new Screen(content);
	});

	afterEach(() => content.remove());

	/** The boxes each row shows now. */
	const boxes = () => [...screen.rows.children].map((row) => [...row.children]);

	/** Draws `drawn` onto the screen. */
	const draw = (drawn: Frame) => screen.draw(drawn, vt, () => {});

	it("draws a changed row again only when its cells differ from what it shows", () => {
		draw(
			frame(2, [
				{ y: 0, cells: cells("abc"), wrapped: false },
				{ y: 1, cells: cells("def"), wrapped: false },
			]),
		);
		const [first, second] = boxes();
		draw(
			frame(2, [
				{ y: 0, cells: cells("abc"), wrapped: true },
				{ y: 1, cells: cells("deg"), wrapped: false },
			]),
		);
		const [firstAfter, secondAfter] = boxes();
		assert.ok(firstAfter?.length === 1 && firstAfter[0] === first?.[0], "the same cells keep their boxes");
		assert.notEqual(secondAfter?.[0], second?.[0], "other cells are drawn again");
		assert.equal(screen.rows.children[1]?.textContent, "deg");
		assert.equal(screen.rows.children[0]?.hasAttribute("data-wrapped"), true, "a soft wrap is marked anyway");
	});

	it("draws every row again after a new cell width, an emptied screen, or a row that went", (t) => {
		const both = () =>
			frame(2, [
				{ y: 0, cells: cells("abc"), wrapped: false },
				{ y: 1, cells: cells("def"), wrapped: false },
			]);
		draw(both());
		let before = boxes();
		// The measuring run of 100 characters is given a width (`cellOf`): nine pixels each, whatever the machine's fonts.
		t.mock.method(HTMLSpanElement.prototype, "getBoundingClientRect", () => ({ width: 900, height: 16 }));
		screen.measure();
		assert.equal(screen.cell.width, 9);
		draw(both());
		assert.ok(
			boxes().every((row, y) => row[0] !== before[y]?.[0]),
			"a new cell width draws every row",
		);
		before = boxes();
		screen.clear();
		draw(both());
		assert.equal(boxes().length, 2);
		assert.ok(
			boxes().every((row, y) => row[0] !== before[y]?.[0]),
			"an emptied screen draws every row",
		);
		draw(frame(1, []));
		draw(frame(2, [{ y: 1, cells: cells("def"), wrapped: false }]));
		assert.equal(screen.rows.children[1]?.textContent, "def", "a row made again is drawn");
	});
});
