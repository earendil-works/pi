// Key names as declarations, changes and the Pi's file write them (`src/api/v1/shared/key-names.ts`): read in any order
// and case, written back in the order mod, ctrl, alt, shift, super with each key as listed (`pageUp`), physical keys by
// their code, two steps one space apart; refused: an unknown key or modifier, a modifier twice, three steps, nothing; a
// plain key is one without mod, ctrl, alt or super, and no function key.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isPlainStep, parseKey } from "@earendil-works/pi-roam/v1";

/** `text` read, which must be a key. */
function parsed(text: string) {
	const key = parseKey(text);
	if (key.kind === "invalid") assert.fail(`${text}: ${key.reason}`);
	return key;
}

describe("reading and writing back", () => {
	it("reads modifiers in any order and case, and writes them back in one order", () => {
		assert.equal(parsed("shift+mod+T").text, "mod+shift+t");
		assert.equal(parsed("super+Shift+alt+ctrl+mod+x").text, "mod+ctrl+alt+shift+super+x");
		assert.equal(parsed("ctrl+K").text, "ctrl+k");
	});

	it("writes named keys as listed, symbols as they are", () => {
		assert.equal(parsed("mod+PAGEUP").text, "mod+pageUp");
		assert.equal(parsed("mod+shift+=").text, "mod+shift+=");
		assert.equal(parsed("mod+-").text, "mod+-");
		assert.equal(parsed("alt+\\").text, "alt+\\");
		assert.equal(parsed("F12").text, "f12");
		assert.equal(parsed("escape").text, "escape");
	});

	it("keeps a physical key's code as written", () => {
		const key = parsed("mod+[KeyA]");
		assert.equal(key.text, "mod+[KeyA]");
		assert.deepEqual(key.steps[0].key, { kind: "code", code: "KeyA" });
		assert.equal(parsed("[Digit1]").text, "[Digit1]");
	});

	it("reads two steps, one space between them written back", () => {
		const key = parsed("  mod+k    mod+S ");
		assert.equal(key.text, "mod+k mod+s");
		assert.equal(key.steps.length, 2);
	});

	it("refuses an unknown key or modifier, a modifier twice, three steps and nothing", () => {
		for (const text of [
			"mod+nokey",
			"cmd+k",
			"mod+mod+k",
			"mod+a mod+b mod+c",
			"",
			"  ",
			"mod+",
			"mod++",
			"f13",
			"[]",
		])
			assert.equal(parseKey(text).kind, "invalid", text);
	});
});

describe("plain keys", () => {
	it("is plain without mod, ctrl, alt or super, with Shift alone, and not a function key", () => {
		const plain = (text: string) => isPlainStep(parsed(text).steps[0]);
		assert.deepEqual(
			["enter", "shift+enter", "backspace", "a", "mod+k", "ctrl+r", "alt+enter", "super+e", "f2", "shift+f5"].map(
				plain,
			),
			[true, true, true, true, false, false, false, false, false, false],
		);
	});
});
