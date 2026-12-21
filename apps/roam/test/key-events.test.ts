// Key presses against key names (`src/api/v1/web/key-events.ts`): a letter or digit by the layout's `event.key` (a German
// layout's `z`), else by its place (a Cyrillic layout, Option on a Mac giving "†", a shifted digit); a symbol by its
// place (Shift+= as `=`, the numpad's + and − as `=` and `-`); a named key by its key; a physical key by `event.code`;
// `mod` as Cmd on a Mac and Ctrl elsewhere, `ctrl` the Control key (off a Mac the same as `mod`), `super` the Windows
// key (on a Mac the same as `mod`); a modifier alone is no step; a press written as a person writes it; and keys written
// for people on a Mac and elsewhere, two steps too, as text and as a step's parts (one per key cap).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type KeyStep, parseKey } from "@earendil-works/pi-roam/v1";
import {
	isModifierKey,
	keyLabel,
	pressedIndexKeys,
	pressedOf,
	pressedStep,
	stepIndexKey,
	stepMatches,
	stepParts,
} from "../src/api/v1/web/key-events.ts";

/** A keyboard event's fields a press reads. */
function event(init: Partial<KeyboardEvent> & { readonly key: string; readonly code: string }): KeyboardEvent {
	// A test's stand-in for the browser's event: only the fields a press reads.
	return { metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...init } as KeyboardEvent;
}

/** `text`'s first step. */
function step(text: string): KeyStep {
	const key = parseKey(text);
	if (key.kind === "invalid") assert.fail(key.reason);
	return key.steps[0];
}

/** Whether a press of `init` is `text` on a Mac (`apple`) or elsewhere. */
function matches(text: string, init: Parameters<typeof event>[0], apple: boolean): boolean {
	return stepMatches(step(text), pressedOf(event(init)), apple);
}

describe("naming a press", () => {
	it("names a letter by the layout: a German layout's z is z, wherever it sits", () => {
		assert.equal(pressedOf(event({ key: "z", code: "KeyY", ctrlKey: true })).name, "z");
		assert.ok(matches("mod+z", { key: "z", code: "KeyY", ctrlKey: true }, false));
		assert.ok(!matches("mod+y", { key: "z", code: "KeyY", ctrlKey: true }, false));
	});

	it("names by place where the layout gives no Latin letter or digit: Cyrillic, Option on a Mac, a shifted digit", () => {
		assert.equal(pressedOf(event({ key: "е", code: "KeyT", ctrlKey: true })).name, "t");
		assert.equal(pressedOf(event({ key: "†", code: "KeyT", altKey: true })).name, "t");
		assert.equal(pressedOf(event({ key: "!", code: "Digit1", shiftKey: true })).name, "1");
		assert.ok(matches("alt+t", { key: "†", code: "KeyT", altKey: true }, true));
	});

	it("names a symbol by its place, the numpad's + and − as = and -", () => {
		assert.ok(matches("mod+shift+=", { key: "+", code: "Equal", metaKey: true, shiftKey: true }, true));
		assert.ok(matches("mod+=", { key: "+", code: "NumpadAdd", metaKey: true }, true));
		assert.ok(matches("mod+-", { key: "-", code: "NumpadSubtract", ctrlKey: true }, false));
		assert.ok(matches("mod+-", { key: "ß", code: "Minus", ctrlKey: true }, false));
	});

	it("names a named key by its key", () => {
		assert.equal(pressedOf(event({ key: "Enter", code: "NumpadEnter" })).name, "enter");
		assert.equal(pressedOf(event({ key: " ", code: "Space" })).name, "space");
		assert.equal(pressedOf(event({ key: "PageUp", code: "PageUp" })).name, "pageUp");
		assert.equal(pressedOf(event({ key: "F5", code: "F5" })).name, "f5");
	});

	it("matches a physical key by its code, whatever the layout labels it", () => {
		assert.ok(matches("mod+[KeyA]", { key: "q", code: "KeyA", ctrlKey: true }, false));
		assert.ok(!matches("mod+[KeyA]", { key: "a", code: "KeyQ", ctrlKey: true }, false));
		const pressed = pressedOf(event({ key: "q", code: "KeyA", ctrlKey: true }));
		assert.equal(pressedIndexKeys(pressed).byCode, stepIndexKey(step("mod+[KeyA]"), false));
		assert.equal(pressedIndexKeys(pressed).byName, stepIndexKey(step("ctrl+q"), false));
	});

	it("is no step for a modifier alone", () => {
		assert.deepEqual(["Meta", "Control", "Shift", "Alt", "AltGraph", "a"].map(isModifierKey), [
			true,
			true,
			true,
			true,
			true,
			false,
		]);
	});
});

describe("modifiers by device", () => {
	it("takes mod as Cmd on a Mac and Ctrl elsewhere, ctrl as Control, super as the Windows key", () => {
		assert.ok(matches("mod+k", { key: "k", code: "KeyK", metaKey: true }, true));
		assert.ok(!matches("mod+k", { key: "k", code: "KeyK", ctrlKey: true }, true));
		assert.ok(matches("ctrl+k", { key: "k", code: "KeyK", ctrlKey: true }, true));
		assert.ok(matches("mod+k", { key: "k", code: "KeyK", ctrlKey: true }, false));
		assert.ok(matches("ctrl+k", { key: "k", code: "KeyK", ctrlKey: true }, false));
		assert.ok(matches("super+k", { key: "k", code: "KeyK", metaKey: true }, false));
		assert.ok(matches("super+k", { key: "k", code: "KeyK", metaKey: true }, true));
		assert.equal(stepIndexKey(step("ctrl+t"), false), stepIndexKey(step("mod+t"), false));
		assert.notEqual(stepIndexKey(step("ctrl+t"), true), stepIndexKey(step("mod+t"), true));
	});

	it("writes a press as a person writes it here", () => {
		const press = pressedOf(event({ key: "k", code: "KeyK", metaKey: true, ctrlKey: true, shiftKey: true }));
		assert.deepEqual(pressedStep(press, true).mod && pressedStep(press, true).ctrl, true);
		assert.equal(pressedStep(press, false).super, true);
		const unnamed = pressedOf(event({ key: "Unidentified", code: "IntlBackslash", ctrlKey: true }));
		assert.deepEqual(pressedStep(unnamed, false).key, { kind: "code", code: "IntlBackslash" });
	});
});

describe("written for people", () => {
	it("writes a key as a Mac's menus do, and as other systems do", () => {
		const label = (text: string, apple: boolean) => {
			const key = parseKey(text);
			if (key.kind === "invalid") assert.fail(key.reason);
			return keyLabel(key.steps, apple);
		};
		assert.equal(label("mod+shift+t", true), "⇧⌘T");
		assert.equal(label("mod+shift+t", false), "Ctrl+Shift+T");
		assert.equal(label("ctrl+alt+enter", true), "⌃⌥↩");
		assert.equal(label("alt+enter", false), "Alt+Enter");
		assert.equal(label("mod+k mod+s", true), "⌘K ⌘S");
		assert.equal(label("mod+k mod+s", false), "Ctrl+K Ctrl+S");
		assert.equal(label("mod+[KeyA]", false), "Ctrl+A");
		assert.equal(label("mod+[IntlBackslash]", true), "⌘IntlBackslash");
		assert.equal(label("escape", false), "Esc");
		assert.equal(label("super+e", false), "Super+E");
	});

	it("gives a step's parts, one per cap: the modifiers in the device's order, then the key", () => {
		assert.deepEqual(stepParts(step("mod+shift+t"), true), { modifiers: ["⇧", "⌘"], key: "T", separator: "" });
		assert.deepEqual(stepParts(step("mod+shift+t"), false), {
			modifiers: ["Ctrl", "Shift"],
			key: "T",
			separator: "+",
		});
		assert.deepEqual(stepParts(step("ctrl+alt+shift+mod+enter"), true).modifiers, ["⌃", "⌥", "⇧", "⌘"]);
		assert.deepEqual(stepParts(step("super+alt+shift+ctrl+k"), false).modifiers, ["Ctrl", "Alt", "Shift", "Super"]);
		assert.deepEqual(stepParts(step("escape"), false), { modifiers: [], key: "Esc", separator: "+" });
	});
});
