// A terminal's frames on the page (`plugins/terminals/ghostty.ts`, `VtTerminal.frame`): what the page reads out of
// libghostty-vt before it draws, on a 190 by 56 terminal (a large pane on a desktop) whose rows are coloured runs of
// ten cells, one in three of them beyond ASCII. Measured: full frames per second (every row read: after a snapshot,
// a resize, and each line a full screen scrolls), frames per second after a program repaints ten rows at the bottom
// (a prompt and its status lines), each sample 50 frames, the first sample apart as cold; and the JS heap allocated per
// full frame. libghostty-vt in Node, as the page's: no browser, nothing launched. Run from apps/roam with Node 26,
// on an otherwise idle machine (or `bench:compare`):
//   node --conditions=source --disable-warning=ExperimentalWarning bench/terminals.ts

import { readFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { Ghostty } from "../plugins/terminals/ghostty.ts";
import { benchResults } from "./support/result.ts";

const COLS = 190;
const ROWS = 56;

/** Row `y` as a program prints it: coloured runs of ten cells, one in three beyond ASCII, the colours turning by `turn`. */
function line(y: number, turn: number): string {
	let text = "";
	for (let x = 0; x + 10 <= COLS; x += 10) {
		text += `\x1b[3${((x / 10 + y + turn) % 7) + 1}m${x % 30 === 0 ? "héllo→wörd" : "abcd efghi"}`;
	}
	return `${text}\x1b[0m`;
}

const encoder = new TextEncoder();
const ghostty = await Ghostty.load(
	await readFile(new URL("../plugins/terminals/vendor/ghostty/ghostty-vt.wasm", import.meta.url)),
);
const vt = ghostty.terminal({ cols: COLS, rows: ROWS, scrollback: 1000 });
vt.write(encoder.encode(Array.from({ length: ROWS - 1 }, (_, y) => line(y, 0)).join("\r\n")));

let turn = 0;

/** A program repainting the ten rows at the bottom, each in new colours. */
function repaint(): void {
	turn++;
	let text = `\x1b[${ROWS - 10};1H`;
	for (let y = ROWS - 10; y < ROWS; y++) text += `\x1b[2K${line(y, turn)}${y < ROWS - 1 ? "\r\n" : ""}`;
	vt.write(encoder.encode(text));
}

/** How many frames one sample times. */
const PER_SAMPLE = 50;

/** Times `PER_SAMPLE` frames, each after `before`: frames per second. */
function sample(all: boolean, before: () => void): number {
	let cells = 0;
	let elapsed = 0;
	for (let i = 0; i < PER_SAMPLE; i++) {
		before();
		const start = performance.now();
		for (const row of vt.frame(all).changed) cells += row.cells.length;
		elapsed += performance.now() - start;
	}
	// The cells read are kept, so no frame is optimized away.
	if (cells === 0) throw new Error("bench: no cell read");
	return (PER_SAMPLE / elapsed) * 1000;
}

const nothing = () => {};
const results = benchResults("terminals");
const RUNS = results.runs(20, 10);
const coldFull = sample(true, nothing);
results.opsPerSecond(
	"terminals: a full frame",
	Array.from({ length: RUNS }, () => sample(true, nothing)),
	{ cold: coldFull },
);
const coldRepaint = sample(false, repaint);
results.opsPerSecond(
	"terminals: a frame after ten rows repainted",
	Array.from({ length: RUNS }, () => sample(false, repaint)),
	{ cold: coldRepaint },
);
results.allocated("terminals: a full frame, allocated", () => vt.frame(true), PER_SAMPLE);
vt.free();
await results.write();
