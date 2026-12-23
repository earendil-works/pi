// Key caps (`key-caps.tsx`): one cap per key, a step's modifiers in the device's order and then its key, on a Mac side
// by side (⇧ ⌘ T) and elsewhere with "+" written between them (Ctrl + Shift + T); a two-step key's steps each a group,
// parted by a space; the shortcut's text is the key as written for people (`keyLabel`), so it reads as before.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import "@earendil-works/pi-roam/v1/testing/component";
import { type KeySteps, parseKey } from "@earendil-works/pi-roam/v1";
import { keyLabel } from "@earendil-works/pi-roam/v1/web/kit";
import { renderToStaticMarkup } from "react-dom/server";
import { KeyCaps } from "../key-caps.tsx";

/** `text`'s steps. */
function steps(text: string): KeySteps {
	const key = parseKey(text);
	if (key.kind === "invalid") assert.fail(key.reason);
	return key.steps;
}

/** `text` drawn as caps on a Mac (`apple`) or elsewhere: the shortcut's element. */
function drawn(text: string, apple: boolean, className?: string): HTMLElement {
	const box = document.createElement("div");
	box.innerHTML = renderToStaticMarkup(<KeyCaps apple={apple} className={className} steps={steps(text)} />);
	const shortcut = box.querySelector<HTMLElement>("[data-key-caps]");
	assert.ok(shortcut !== null, "the shortcut");
	return shortcut;
}

/** Each step's caps, as text. */
function caps(shortcut: HTMLElement): string[][] {
	return Array.from(shortcut.querySelectorAll("[data-key-step]"), (step) =>
		Array.from(step.querySelectorAll("kbd"), (cap) => cap.textContent ?? ""),
	);
}

describe("key caps", () => {
	it("draws one cap per key on a Mac, the modifiers' signs side by side", () => {
		const shortcut = drawn("mod+shift+t", true);
		assert.deepEqual(caps(shortcut), [["⇧", "⌘", "T"]]);
		assert.equal(shortcut.textContent, "⇧⌘T");
		assert.deepEqual(caps(drawn("ctrl+alt+shift+mod+enter", true)), [["⌃", "⌥", "⇧", "⌘", "↩"]]);
	});

	it("draws one cap per key elsewhere, with + written between them", () => {
		const shortcut = drawn("mod+shift+t", false);
		assert.deepEqual(caps(shortcut), [["Ctrl", "Shift", "T"]]);
		assert.equal(shortcut.textContent, "Ctrl+Shift+T");
		assert.deepEqual(caps(drawn("escape", false)), [["Esc"]]);
	});

	it("draws a two-step key as two groups parted by a space", () => {
		assert.deepEqual(caps(drawn("mod+k mod+s", true)), [
			["⌘", "K"],
			["⌘", "S"],
		]);
		assert.equal(drawn("mod+k mod+s", true).textContent, "⌘K ⌘S");
		assert.equal(drawn("mod+k mod+s", false).textContent, "Ctrl+K Ctrl+S");
	});

	it("reads as the key written for people, its text keyLabel's", () => {
		for (const text of ["mod+shift+t", "ctrl+alt+enter", "mod+k mod+s", "super+e", "mod+[IntlBackslash]"])
			for (const apple of [true, false])
				assert.equal(drawn(text, apple).textContent, keyLabel(steps(text), apple), `${text}, apple ${apple}`);
	});

	it("gives the shortcut and each key the class it is given", () => {
		const shortcut = drawn("mod+shift+t", false, "rows");
		assert.ok(shortcut.classList.contains("rows"), "the shortcut");
		for (const cap of shortcut.querySelectorAll("[data-key-step] kbd")) assert.ok(cap.classList.contains("rows"));
	});
});
