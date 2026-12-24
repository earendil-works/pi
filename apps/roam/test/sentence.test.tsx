// A translated sentence with parts of the page among its words (`src/api/v1/web/sentence.ts`): a message rendered with
// `slot(index)` values is cut at its slots in the order its language put them, its own words between them and no empty
// words; `Sentence` puts each part in its slot's place, and a part stays mounted while the sentence changes shape.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import "@earendil-works/pi-roam/v1/testing/component";
import { type ReactNode, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { Sentence, sentenceParts, slot } from "../src/api/v1/web/sentence.ts";

/** A message of two values, as a language orders them. */
const workOnIn = {
	en: (place: string, folder: string) => `Work on ${place} in ${folder}`,
	ja: (place: string, folder: string) => `${place}で${folder}を使って作業`,
	reversed: (place: string, folder: string) => `${folder}: ${place}`,
};

describe("sentenceParts", () => {
	it("keeps the words around each slot, in the English order", () => {
		assert.deepEqual(sentenceParts(workOnIn.en(slot(0), slot(1))), [
			{ kind: "text", text: "Work on " },
			{ kind: "slot", index: 0 },
			{ kind: "text", text: " in " },
			{ kind: "slot", index: 1 },
		]);
	});

	it("starts with a slot and ends with words where the language puts them so, no empty words", () => {
		assert.deepEqual(sentenceParts(workOnIn.ja(slot(0), slot(1))), [
			{ kind: "slot", index: 0 },
			{ kind: "text", text: "で" },
			{ kind: "slot", index: 1 },
			{ kind: "text", text: "を使って作業" },
		]);
	});

	it("names each slot by its value, whatever order the language gives them", () => {
		assert.deepEqual(sentenceParts(workOnIn.reversed(slot(0), slot(1))), [
			{ kind: "slot", index: 1 },
			{ kind: "text", text: ": " },
			{ kind: "slot", index: 0 },
		]);
	});

	it("tells any number of slots apart, two side by side too", () => {
		const slots = Array.from({ length: 12 }, (_, index) => slot(index));
		assert.deepEqual(sentenceParts(`${slots[11]}${slots[10]}, and ${slots.slice(0, 10).join("、")}.`).slice(0, 4), [
			{ kind: "slot", index: 11 },
			{ kind: "slot", index: 10 },
			{ kind: "text", text: ", and " },
			{ kind: "slot", index: 0 },
		]);
	});

	it("a text without slots is its words alone, an empty one nothing", () => {
		assert.deepEqual(sentenceParts("Work without a project"), [{ kind: "text", text: "Work without a project" }]);
		assert.deepEqual(sentenceParts(""), []);
	});
});

/** `node` drawn into a fresh root: its element, `render` to draw it anew, `close` to unmount it. */
function drawn(node: ReactNode) {
	const element = document.createElement("p");
	const root = createRoot(element);
	const render = (next: ReactNode) => flushSync(() => root.render(next));
	render(node);
	return { element, render, close: () => root.unmount() };
}

describe("Sentence", () => {
	it("puts each part in its slot's place, in the language's order", () => {
		const parts = [<b key="place">webshop</b>, <i key="folder">~/code/pi</i>];
		const shown = drawn(<Sentence slots={parts} text={workOnIn.en(slot(0), slot(1))} />);
		try {
			assert.equal(shown.element.innerHTML, "Work on <b>webshop</b> in <i>~/code/pi</i>");
			shown.render(<Sentence slots={parts} text={workOnIn.reversed(slot(0), slot(1))} />);
			assert.equal(shown.element.innerHTML, "<i>~/code/pi</i>: <b>webshop</b>");
		} finally {
			shown.close();
		}
	});

	it("draws a part a language names twice in both places, a slot of no part as nothing", () => {
		const shown = drawn(<Sentence slots={[<b key="name">Ann</b>]} text={`${slot(0)} and ${slot(0)}${slot(1)}`} />);
		try {
			assert.equal(shown.element.innerHTML, "<b>Ann</b> and <b>Ann</b>");
		} finally {
			shown.close();
		}
	});

	it("keeps a part mounted while the sentence changes shape around it", () => {
		let mounts = 0;
		function Picker() {
			// A state's first value is made once per mount.
			useState(() => mounts++);
			return <b>webshop</b>;
		}
		const place = <Picker key="place" />;
		const folder = <i key="folder">~/code/pi</i>;
		const shown = drawn(<Sentence slots={[place]} text={`Work on ${slot(0)}`} />);
		try {
			shown.render(<Sentence slots={[place, folder]} text={workOnIn.ja(slot(0), slot(1))} />);
			shown.render(<Sentence slots={[place, folder]} text={workOnIn.reversed(slot(0), slot(1))} />);
			assert.equal(shown.element.innerHTML, "<i>~/code/pi</i>: <b>webshop</b>");
			assert.equal(mounts, 1, "the picker mounted once");
		} finally {
			shown.close();
		}
	});
});
