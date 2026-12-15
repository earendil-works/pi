// The text size's commands (`text-size.tsx`) on page stand-ins (`chrome-stand-ins.tsx`), off a Mac (Ctrl): Bigger
// text, Smaller text and Actual text size run from their default keys with nothing focused and with the focus on the bar,
// Shift and the numpad's keys too, each a step through the sizes and kept for the device; a held key goes on (the
// commands repeat); a key the person removed and added (`KeyRules`) follows their change; an app keeping the reader in
// (the chrome hidden) leaves the keys to the browser. The handlers live in the chrome's page hold: no listener of its
// own.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type FacetSelf,
	type P4Principal,
	type PluginFacet,
} from "@earendil-works/p4/v1";
import type { PageStandIns } from "@earendil-works/p4/v1/testing/page";
import { KeyRules } from "@earendil-works/p4/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { A, C, chromeStandIns, PI } from "./chrome-stand-ins.tsx";

let page: PageStandIns | undefined;

beforeEach(() => {
	// Off a Mac: `mod` is Ctrl. The platform is read at each press.
	Object.defineProperty(navigator, "platform", { value: "Win32", configurable: true });
	localStorage.clear();
	document.documentElement.style.removeProperty("font-size");
});

afterEach(async () => {
	const done = page;
	page = undefined;
	if (done === undefined) return;
	try {
		assert.deepEqual(done.errors, []);
	} finally {
		await done.close(context);
	}
});

/** The person's changes: Bigger text on Ctrl+Shift+B in place of Ctrl+=. */
const annaKeys = defineFacet((_host, self: FacetSelf) => {
	self.contribute(KeyRules, {
		pi: new Map(),
		person: new Map([["pi.chrome.text-bigger", { add: ["mod+shift+b"], remove: ["mod+="] }]]),
	});
});

/** The app's page at `A` (`address`), its chrome's holds mounted (the text size's handlers among them). */
async function opened(
	address = `/w/${PI}/${A}/${C}?app=p4-test-app.app`,
	facets: readonly PluginFacet<P4Principal>[] = [],
): Promise<PageStandIns> {
	page = await chromeStandIns({ address, facets }, context);
	await waitFor(() => assert.ok(document.querySelector("[data-items]") !== null, "the app drawn"));
	return page;
}

/** A key press's fields: its key, its place, the modifiers held, whether it is a held key's repeat. */
type Press = { readonly key: string; readonly code: string } & Partial<
	Pick<KeyboardEventInit, "ctrlKey" | "shiftKey" | "repeat">
>;

/** Presses `keys` on `selector`'s element (none: nothing focused, the body), and answers the event. */
function press(selector: string | null, keys: Press): KeyboardEvent {
	const target = selector === null ? document.body : document.querySelector<HTMLElement>(selector);
	if (target === null) assert.fail(`${selector} is not drawn`);
	(document.activeElement as HTMLElement | null)?.blur();
	if (selector !== null) target.focus();
	const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...keys });
	target.dispatchEvent(event);
	return event;
}

/** The root's font size the page shows ("" at the page's own) and the size kept for the device. */
const size = () => [document.documentElement.style.fontSize, localStorage.getItem("p4.chrome.text-size")];

const EQUAL = { key: "=", code: "Equal", ctrlKey: true } as const;
const MINUS = { key: "-", code: "Minus", ctrlKey: true } as const;
const ZERO = { key: "0", code: "Digit0", ctrlKey: true } as const;

describe("the text size's commands", () => {
	it("Ctrl+= and Ctrl+- step through the sizes, Ctrl+0 brings the page's own back, each kept for the device", async () => {
		await opened();
		const event = press(null, EQUAL);
		assert.ok(event.defaultPrevented, "the dispatcher took it: the browser zooms nothing");
		assert.deepEqual(size(), ["110%", "1.1"]);
		press(null, { ...EQUAL, key: "+", shiftKey: true });
		assert.deepEqual(size(), ["125%", "1.25"], "Ctrl+Shift+= (a +) a step too");
		press("[data-top-bar] button", MINUS);
		assert.deepEqual(size(), ["110%", "1.1"], "with the focus on the bar too: the page-level scope is on every walk");
		press(null, ZERO);
		assert.deepEqual(size(), ["", null]);
	});

	it("takes the numpad's + and − as the same keys, and a held key goes on", async () => {
		await opened();
		press(null, { key: "+", code: "NumpadAdd", ctrlKey: true });
		press(null, { ...EQUAL, repeat: true });
		press(null, { ...EQUAL, repeat: true });
		assert.deepEqual(size(), ["150%", "1.5"]);
		press(null, { key: "-", code: "NumpadSubtract", ctrlKey: true });
		press(null, { ...MINUS, repeat: true });
		assert.deepEqual(size(), ["110%", "1.1"]);
		press(null, { ...ZERO, repeat: true });
		assert.deepEqual(size(), ["110%", "1.1"], "Actual text size doesn't repeat: a held Ctrl+0 runs it once");
	});

	it("follows the person's change of its keys", async () => {
		await opened(undefined, [{ name: "anna-keys", facet: annaKeys }]);
		const event = press(null, EQUAL);
		assert.deepEqual([event.defaultPrevented, size()], [false, ["", null]], "the removed key goes on to the browser");
		press(null, { key: "B", code: "KeyB", ctrlKey: true, shiftKey: true });
		assert.deepEqual(size(), ["110%", "1.1"]);
	});

	it("does nothing in an app keeping the reader in: the page-level commands are off", async () => {
		await opened(`/w/${PI}/${A}/-/hidden?app=p4-test-app.kiosk`);
		await waitFor(() => assert.ok(document.querySelector("[data-top-bar]") === null, "the chrome hidden"));
		const event = press(null, EQUAL);
		assert.deepEqual([event.defaultPrevented, size()], [false, ["", null]]);
	});
});
