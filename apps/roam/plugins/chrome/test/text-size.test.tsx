// The text size's commands (`text-size.tsx`) in a page of its own (`chrome-world.tsx`), off a Mac (Ctrl): Bigger
// text, Smaller text and Actual text size run from their default keys with nothing focused and with the focus on the bar,
// Shift and the numpad's keys too, each a step through the sizes and kept for the device; a held key goes on (the
// commands repeat), Actual text size's runs once; a key the person removed and added (`KeyRules`) follows their change; an
// app keeping the reader in (the chrome hidden) leaves the keys to the browser. The handlers live in the chrome's page
// hold: no listener of its own.
// roam-test: plugins test/plugins/test-app test/plugins/test-home test/plugins/chrome-kinds

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defineFacet, type FacetSelf, type PiRoamPrincipal, type PluginFacet } from "@earendil-works/pi-roam/v1";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { KeyRules } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { onPlatform } from "../../../test/platform.ts";
import { present } from "../../../test/world-page.tsx";
import { chromePage, type Tree } from "./chrome-world.tsx";

/** The person's changes: Bigger text on Ctrl+Shift+B in place of Ctrl+=. */
const annaKeys = defineFacet((_host, self: FacetSelf) => {
	self.contribute(KeyRules, {
		admin: new Map(),
		pi: new Map(),
		person: new Map([["pi.chrome.text-bigger", { add: ["mod+shift+b"], remove: ["mod+="] }]]),
	});
});

/** The app's page at `C` (`address`), its chrome's holds mounted (the text size's handlers among them). */
async function opened(
	address: (tree: Tree) => string = ({ PI, A, C }) => `/w/${PI}/${A}/${C}?app=roam-test-app.app`,
	facets: readonly PluginFacet<PiRoamPrincipal>[] = [],
): Promise<ComponentPage> {
	const { page } = await chromePage({ address, facets });
	await present("[data-items]");
	return page;
}

/**
 * Holds Ctrl and types `keys` (`page.user.keyboard`'s) on `selector`'s element (none: nothing focused, the body);
 * answers whether the page took the last press, which the browser then does nothing for.
 */
async function press(page: ComponentPage, selector: string | null, keys: string): Promise<boolean> {
	(document.activeElement as HTMLElement | null)?.blur();
	if (selector !== null) (await present(selector)).focus();
	assert.ok(document.activeElement === (selector === null ? document.body : document.querySelector(selector)));
	let last: KeyboardEvent | undefined;
	// Reached whatever the page's own listeners do: the event's answer is read once they all ran.
	const note = (event: KeyboardEvent) => {
		last = event;
	};
	window.addEventListener("keydown", note, { capture: true });
	await page.user.keyboard(`{Control>}${keys}{/Control}`);
	window.removeEventListener("keydown", note, { capture: true });
	return last!.defaultPrevented;
}

/** The root's font size the page shows ("" at the page's own) and the size kept for the device. */
const size = () => [document.documentElement.style.fontSize, localStorage.getItem("pi-roam.chrome.text-size")];

describe("the text size's commands", () => {
	onPlatform("Win32");

	it("Ctrl+= and Ctrl+- step through the sizes, Ctrl+0 brings the page's own back, each kept for the device", async () => {
		const page = await opened();
		assert.ok(await press(page, null, "="), "the dispatcher took it: the browser zooms nothing");
		assert.deepEqual(size(), ["110%", "1.1"]);
		await press(page, null, "{Shift>}+{/Shift}");
		assert.deepEqual(size(), ["125%", "1.25"], "Ctrl+Shift+= (a +) a step too");
		await press(page, "[data-top-bar] [data-account]", "-");
		assert.deepEqual(size(), ["110%", "1.1"], "with the focus on the bar too: the page-level scope is on every walk");
		await press(page, null, "0");
		assert.deepEqual(size(), ["", null]);
	});

	it("takes the numpad's + and − as the same keys, and a held key goes on", async (t) => {
		const page = await opened();
		await press(page, null, "[NumpadAdd]");
		assert.deepEqual(size(), ["110%", "1.1"]);
		await press(page, null, "{=>2/}");
		assert.deepEqual(size(), ["150%", "1.5"], "held for two presses, two steps");
		await press(page, null, "[NumpadSubtract]");
		assert.deepEqual(size(), ["125%", "1.25"]);
		await press(page, null, "{->3/}");
		assert.deepEqual(size(), ["90%", "0.9"]);
		// Each run of it takes the kept size away.
		const runs = t.mock.method(Storage.prototype, "removeItem");
		await press(page, null, "{0>3/}");
		assert.deepEqual(size(), ["", null]);
		assert.deepEqual(
			runs.mock.calls.map(({ arguments: args }) => args),
			[["pi-roam.chrome.text-size"]],
			"Actual text size doesn't repeat: a held Ctrl+0 runs it once",
		);
	});

	it("follows the person's change of its keys", async () => {
		const page = await opened(undefined, [{ name: "anna-keys", facet: annaKeys }]);
		assert.equal(await press(page, null, "="), false, "the removed key goes on to the browser");
		assert.deepEqual(size(), ["", null]);
		await press(page, null, "{Shift>}B{/Shift}");
		assert.deepEqual(size(), ["110%", "1.1"]);
	});

	it("does nothing in an app keeping the reader in: the page-level commands are off", async () => {
		const page = await opened(({ PI, A }) => `/w/${PI}/${A}/-/hidden?app=roam-test-app.kiosk`);
		await waitFor(() => assert.ok(document.querySelector("[data-top-bar]") === null, "the chrome hidden"));
		assert.equal(await press(page, null, "="), false);
		assert.deepEqual(size(), ["", null]);
	});
});
