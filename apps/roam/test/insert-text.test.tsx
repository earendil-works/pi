// `insertText` (`/v1/testing/page`, `testing/page/insert-text.ts`): text written as a browser's `Input.insertText`
// writes it: one `beforeinput` and one `input` of type `insertText` carrying the whole text and no key events; the text
// goes in at the caret (inside a text node, or as a node of its own where the caret is between elements) and the caret
// after it; an input the editor prevents puts nothing into the DOM; with no caret in the element (none, or one in another
// element) it throws, sending nothing and changing nothing (Opus's and Astra's review of the base testing part).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { insertText } from "@earendil-works/pi-roam/v1/testing/page";

/** The events `element` got, as `type:inputType:data`. */
function recorded(element: HTMLElement): string[] {
	const seen: string[] = [];
	for (const type of ["keydown", "keypress", "keyup", "beforeinput", "input"])
		element.addEventListener(type, (event) => {
			const input = event as InputEvent;
			seen.push(`${type}:${input.inputType ?? ""}:${input.data ?? ""}`);
		});
	return seen;
}

describe("insertText", () => {
	let field: HTMLElement;
	beforeEach(() => {
		field = document.createElement("div");
		field.contentEditable = "true";
		document.body.append(field);
	});
	afterEach(() => field.remove());

	it("inserts the whole text at the caret in a text node in one input, the caret after it, no key events", () => {
		field.textContent = "ask now";
		const text = field.firstChild!;
		document.getSelection()!.collapse(text, 4);
		const seen = recorded(field);
		insertText(field, "@Leo ");
		assert.equal(field.textContent, "ask @Leo now");
		assert.deepEqual(seen, ["beforeinput:insertText:@Leo ", "input:insertText:@Leo "]);
		assert.equal(document.getSelection()!.anchorNode, text);
		assert.equal(document.getSelection()!.anchorOffset, 9);
	});

	it("puts the text in a node of its own where the caret is between elements", () => {
		field.append(document.createElement("span"));
		document.getSelection()!.collapse(field, 1);
		insertText(field, "x");
		assert.equal(field.lastChild?.textContent, "x");
		assert.equal(document.getSelection()!.anchorNode, field.lastChild);
		assert.equal(document.getSelection()!.anchorOffset, 1);
	});

	it("puts nothing into the DOM when the editor prevents the input, and sends no input event", () => {
		field.textContent = "a";
		document.getSelection()!.collapse(field.firstChild!, 1);
		field.addEventListener("beforeinput", (event) => event.preventDefault());
		const seen = recorded(field);
		insertText(field, "b");
		assert.equal(field.textContent, "a");
		assert.deepEqual(seen, ["beforeinput:insertText:b"]);
	});

	it("throws, sending nothing and changing nothing, with no caret in the element", () => {
		const other = document.createElement("div");
		other.contentEditable = "true";
		other.textContent = "aaaa";
		field.textContent = "bbbb";
		document.body.append(other);
		const seen = recorded(field);
		document.getSelection()!.removeAllRanges();
		assert.throws(() => insertText(field, "x"), /no caret in the element/);
		document.getSelection()!.collapse(other.firstChild!, 2);
		assert.throws(() => insertText(field, "oops"), /no caret in the element/);
		assert.deepEqual([field.textContent, other.textContent, seen], ["bbbb", "aaaa", []]);
		other.remove();
	});
});
