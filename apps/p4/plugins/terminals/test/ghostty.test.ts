// A libghostty-vt terminal's frames (`ghostty.ts`, `VtTerminal.frame`): each cell's text, width, colours and styles;
// a wide character and the column after it; a cluster of combining marks, also one longer than the cell buffer (read
// again); a background colour on a cell without text; only the rows that changed since the last frame, every row when
// asked, none when nothing changed.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { BOLD, type Cell, Ghostty, INVERSE, ITALIC, UNDERLINE, type VtTerminal } from "../ghostty.ts";

const ghostty = await Ghostty.load(await readFile(new URL("../vendor/ghostty/ghostty-vt.wasm", import.meta.url)));

/** A 20 by 5 terminal that took `output`. */
function terminal(output: string): VtTerminal {
	const vt = ghostty.terminal({ cols: 20, rows: 5, scrollback: 100 });
	vt.write(new TextEncoder().encode(output));
	return vt;
}

/** A plain cell of `text`. */
const plain = (text: string): Cell => ({ text, width: 1, fg: -1, bg: -1, flags: 0 });

describe("a frame's cells", () => {
	it("reads each cell's text, width, colours and styles", (t) => {
		const vt = terminal("a\x1b[1;38;2;1;2;3mb\x1b[0m\x1b[3;4;48;2;4;5;6mc\x1b[0m\x1b[7md\x1b[0m中e");
		t.after(() => vt.free());
		const [row] = vt.frame(true).changed;
		assert.deepEqual(row?.cells.slice(0, 7), [
			plain("a"),
			{ text: "b", width: 1, fg: 0x010203, bg: -1, flags: BOLD },
			{ text: "c", width: 1, fg: -1, bg: 0x040506, flags: ITALIC | UNDERLINE },
			{ text: "d", width: 1, fg: -1, bg: -1, flags: INVERSE },
			{ text: "中", width: 2, fg: -1, bg: -1, flags: 0 },
			{ text: "", width: 0, fg: -1, bg: -1, flags: 0 },
			plain("e"),
		]);
		assert.deepEqual(row?.cells[7], plain(""), "an empty cell has no text");
	});

	it("reads a cluster of combining marks, also one longer than the cell buffer", (t) => {
		// libghostty keeps 64 marks of a cluster: 129 bytes of UTF-8, past the 128 of the cell buffer.
		const kept = `a${"\u0301".repeat(64)}`;
		const vt = terminal(`e\u0301 a${"\u0301".repeat(80)} x`);
		t.after(() => vt.free());
		const cells = vt.frame(true).changed[0]?.cells ?? [];
		assert.deepEqual(
			cells.slice(0, 5).map(({ text }) => text),
			["e\u0301", " ", kept, " ", "x"],
		);
	});

	it("reads a background colour on a cell without text", (t) => {
		const vt = terminal("\x1b[48;2;7;8;9m\x1b[K\x1b[0m");
		t.after(() => vt.free());
		const cells = vt.frame(true).changed[0]?.cells ?? [];
		assert.deepEqual(cells[0], { text: "", width: 1, fg: -1, bg: 0x070809, flags: 0 });
		assert.equal(cells.length, 20);
	});
});

describe("a frame's rows", () => {
	it("holds the rows that changed since the last frame, every row when asked, none when nothing changed", (t) => {
		// The cursor rests on the row written to: a cursor moving away changes its row too.
		const vt = terminal("one\r\ntwo\r\nthree\x1b[2;1H");
		t.after(() => vt.free());
		assert.deepEqual(
			vt.frame().changed.map(({ y }) => y),
			[0, 1, 2, 3, 4],
			"the first frame draws every row",
		);
		assert.deepEqual(vt.frame().changed, [], "nothing changed");
		vt.write(new TextEncoder().encode("twice\x1b[2;1H"));
		const frame = vt.frame();
		assert.deepEqual(
			frame.changed.map(({ y, cells }) => [
				y,
				cells
					.slice(0, 5)
					.map(({ text }) => text)
					.join(""),
			]),
			[[1, "twice"]],
		);
		assert.deepEqual(
			vt.frame(true).changed.map(({ y }) => y),
			[0, 1, 2, 3, 4],
			"asked for every row",
		);
	});
});
