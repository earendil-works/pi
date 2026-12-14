// A terminal's keyboard (`keyboard-input.ts`) on a stand-in field (its value and cursor, its events), recording the
// keys it encodes: an input method's Backspace with nothing before the field's cursor (after a paste emptied it) is
// the key itself; its Enter takes the key row's sticky Ctrl, which then applies to nothing after it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { KeyInput } from "../ghostty.ts";
import { KeyboardInput } from "../keyboard-input.ts";

/** A field as the keyboard reads it, its value and cursor set by the test. */
class Field extends EventTarget {
	value = "";
	selectionStart = 0;
	selectionEnd = 0;
}

/** A keyboard on a stand-in field: the keys it encoded, an input method's events, the key row's sticky Ctrl. */
function keyboard() {
	const field = new Field();
	const keys: KeyInput[] = [];
	let held = { ctrl: false, alt: false };
	const input = new KeyboardInput(field as unknown as HTMLTextAreaElement, {
		encodeKey: (key) => {
			keys.push(key);
			return new Uint8Array([0]);
		},
		encodePaste: () => new Uint8Array([1]),
		send: () => {},
		modifiers: () => {
			const taken = held;
			held = { ctrl: false, alt: false };
			return taken;
		},
	});
	/** An input method's event: a keydown that says nothing (keyCode 229), then its `beforeinput`. */
	const ime = (inputType: string) => {
		field.dispatchEvent(Object.assign(new Event("keydown"), { keyCode: 229, key: "Unidentified" }));
		field.dispatchEvent(Object.assign(new Event("beforeinput", { cancelable: true }), { inputType }));
	};
	const ctrl = () => {
		held = { ctrl: true, alt: false };
	};
	return { input, keys, field, ime, ctrl };
}

describe("a terminal's keyboard", () => {
	// Page audit (round 2): a paste emptied the field, and an input method's Backspace then deleted nothing there, so it
	// sent nothing.
	it("sends Backspace for an input method's Backspace with nothing before the field's cursor", () => {
		const { input, keys, ime } = keyboard();
		input.paste("abc");
		ime("deleteContentBackward");
		input.stop();
		assert.deepEqual(
			keys.map(({ code }) => code),
			["Backspace"],
		);
	});

	// Page audit (round 2): an input method's Enter ignored the key row's sticky Ctrl, which then made the next "c" Ctrl+C.
	it("gives an input method's Enter the key row's sticky Ctrl, and nothing after it", () => {
		const { input, keys, field, ime, ctrl } = keyboard();
		ctrl();
		ime("insertLineBreak");
		field.value = "c";
		field.selectionStart = field.selectionEnd = 1;
		field.dispatchEvent(new Event("input"));
		input.stop();
		assert.deepEqual(
			keys.map(({ code, ctrl }) => [code, ctrl === true]),
			[["Enter", true]],
		);
	});
});
