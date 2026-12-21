// Terminal output as plain text (`plain-text.ts`). Pins: escape sequences go (CSI, OSC ended by BEL or ST, charset
// selection, C1 forms); a carriage return starts the line over; a backspace steps back; erase-in-line clears; finished
// lines lose their trailing spaces, the last keeps them (a prompt).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { plainText } from "../plain-text.ts";

describe("plain text", () => {
	it("drops escape sequences", () => {
		assert.equal(plainText("\x1b[1;31mred\x1b[0m \x1b]0;title\x07ok\x1b]8;;x\x1b\\\x1b(Bdone"), "red okdone");
		assert.equal(plainText("\x9b31mc1\x9d0;t\x9c!"), "c1!");
	});

	it("applies carriage returns, backspaces and erase-in-line as a screen shows them", () => {
		assert.equal(plainText("10%\r50%\r100%\n"), "100%\n");
		assert.equal(plainText("abc\bX\n"), "abX\n");
		assert.equal(plainText("long line\rshort\x1b[K\n"), "short\n");
	});

	it("trims finished lines, keeps the last as it is", () => {
		assert.equal(plainText("a   \n$ "), "a\n$ ");
	});
});
