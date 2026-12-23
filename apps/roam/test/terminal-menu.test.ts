// `terminalMenu` (`src/terminal-menu.ts`) over a stand-in terminal: the arrows and j/k move within the options, Enter
// picks, Esc and Ctrl-C leave; the input's end leaves too; the terminal is out of raw mode after each; the pick alone stays,
// and no line is as wide as the terminal.

import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { describe, it } from "node:test";
import { stripVTControlCharacters } from "node:util";
import { type MenuInput, terminalMenu } from "../src/terminal-menu.ts";

const OPTIONS = ["Radius", "A link for this machine"];

/** What the person picks pressing `keys`, what was drawn, and the raw modes set. */
async function pressed(keys: readonly string[], columns = 80, ends = false) {
	const raw: boolean[] = [];
	// A stand-in for the terminal's input: a stream with the one terminal method the menu calls.
	const input = Object.assign(new PassThrough(), {
		setRawMode: (on: boolean) => raw.push(on),
	}) as unknown as MenuInput & PassThrough;
	let drawn = "";
	const picked = terminalMenu("How", OPTIONS, input, {
		columns,
		write: (text: string) => {
			drawn += text;
		},
	});
	for (const key of keys) input.write(key);
	if (ends) input.end();
	return { picked: await picked, drawn, raw };
}

describe("terminalMenu", () => {
	it("moves with the arrows and j/k, never past an end, and picks with Enter", async () => {
		assert.equal((await pressed(["\r"])).picked, 0);
		assert.equal((await pressed(["\x1b[B", "\r"])).picked, 1);
		assert.equal((await pressed(["j", "j", "\r"])).picked, 1);
		assert.equal((await pressed(["\x1b[B", "\x1b[A", "k", "\r"])).picked, 0);
	});

	it("leaves on Esc and Ctrl-C", async () => {
		assert.equal((await pressed(["\x1b"])).picked, undefined);
		assert.equal((await pressed(["\x03"])).picked, undefined);
	});

	it("leaves when the input ends", async () => {
		const { picked, raw } = await pressed([], 80, true);
		assert.deepEqual([picked, raw], [undefined, [true, false]]);
	});

	it("shows its options on a terminal that reports no width", async () => {
		assert.ok((await pressed(["\r"], 0)).drawn.includes("A link for this machine"));
	});

	it("gives the terminal back as it was, the pick alone left standing", async () => {
		for (const keys of [["\r"], ["\x03"]]) {
			const { raw } = await pressed(keys);
			assert.deepEqual(raw, [true, false]);
		}
		const { drawn } = await pressed(["\r"]);
		const left = drawn.slice(drawn.lastIndexOf("\x1b[J"));
		assert.ok(left.includes("Radius"));
		assert.equal(left.includes("A link"), false);
	});

	it("cuts its options to the terminal's width, so a redraw finds its rows", async () => {
		const { drawn } = await pressed(["\x1b[B", "\r"], 12);
		const plain = stripVTControlCharacters(drawn);
		assert.ok(plain.split("\n").every((line) => line.trimStart().length < 12));
	});
});
