// The keys editor in a browser (`keys-section.tsx`, `keys-editor.tsx`, `command-list.tsx`, `command-keys.tsx`,
// `key-recorder.tsx`), at both widths, light and dark: its section of the person's settings (their own modal route's
// Keyboard shortcuts, over Pi's Settings face) draws it in the modal route's pane on a desktop (the modal wider than
// 1000 px) and its sheet on a phone (the full width), and one Back closes the settings; a key recorded with real key
// events is added as the person's key for Actual text size, and once the settings closed that key runs the command (the
// text size back to the page's own); on a phone a command's sheet opens from its row, and every control the section and
// the sheet offer is at least 44 px each way (a text field keeps the kit's height: its row is the target). Skipped
// without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	BROWSER_SKIP,
	type Browser,
	DESKTOP,
	type OpenedPage,
	openPage,
	owner,
	PHONE,
	SHOTS,
	type Viewport,
} from "@earendil-works/pi-roam/v1/testing";
import { meOver, piSettings } from "../../../test/page-tools.ts";

let page: OpenedPage | undefined;

afterEach(async () => {
	await page?.close(context);
	page = undefined;
});

/** Actual text size: the command the person's new key runs. */
const RESET = "pi.chrome.text-reset";

/** Go to tab…: a command with nine keys, its args the tab's number. */
const GO_TO_TAB = "pi.layout.tab";

const EDITOR = `document.querySelector('[data-me-shown="keys"] [data-keys-editor]')`;

/** Pi's Settings face: the page the person's settings open over. */
let settings = "";

/** Pi's Settings face as the owner. */
async function opened(viewport: Viewport, colorScheme: "light" | "dark" = "light"): Promise<Browser> {
	page = await openPage({ plugins: [], as: owner, viewport, colorScheme }, context);
	settings = await piSettings(page);
	await page.open(settings);
	return page.browser;
}

/**
 * Opens the person's settings at Keyboard shortcuts over Pi's Settings face, the editor drawn where it stays: a move
 * within the page, as a link's, so Back returns to the same document (its key rules loaded), never a new load.
 */
async function openEditor(browser: Browser): Promise<void> {
	await browser.evaluate(`void navigation.navigate(${JSON.stringify(meOver(settings, "keys"))})`);
	await browser.wait(`${EDITOR} !== null`);
	// The settings come in as they open: a press lands where the commands are for good.
	await browser.settled(`[data-me-shown="keys"] [data-keys-list]`);
}

/** Shows the acts of a desktop's row (× and + show on the row a pointer is over or the focus is in): its focus there. */
async function reveal(browser: Browser, selector: string): Promise<void> {
	await browser.evaluate(`document.querySelector(${JSON.stringify(selector)}).focus()`);
}

/** Presses `key` (its DevTools description) with `modifiers` (Alt 1, Ctrl 2, Meta 4, Shift 8). */
async function press(browser: Browser, key: Key, modifiers = 0): Promise<void> {
	const event = { key: key.key, code: key.code, windowsVirtualKeyCode: key.keyCode, modifiers };
	await browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...event });
	await browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...event });
}

type Key = { readonly key: string; readonly code: string; readonly keyCode: number };

const KEY_Y: Key = { key: "Y", code: "KeyY", keyCode: 89 };
const EQUAL: Key = { key: "=", code: "Equal", keyCode: 187 };
const ENTER: Key = { key: "Enter", code: "Enter", keyCode: 13 };
/** DevTools' modifier bits. */
const CTRL = 2;
const META = 4;
const SHIFT = 8;

/** `mod`'s modifier bit on `browser`'s device, as the page reads it: Meta on Apple's, Ctrl elsewhere. */
async function modOf(browser: Browser): Promise<number> {
	return (await browser.evaluate<boolean>(`/^(Mac|iPhone|iPad|iPod)/.test(navigator.platform)`)) ? META : CTRL;
}

/** The root's font size the page shows ("" at the page's own). */
const FONT = `document.documentElement.style.fontSize`;

/** Every control in `root` the person can press, and its box, where it is smaller than 44 px either way. */
function smallControls(root: string): string {
	return `[...document.querySelectorAll(${JSON.stringify(`${root} :is(button, a[href], [role="button"])`)})]
		.filter((element) => element.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
		.map((element) => [element, element.getBoundingClientRect()])
		.filter(([, box]) => box.width < 44 || box.height < 44)
		.map(([element, box]) => \`\${element.outerHTML.slice(0, 80)} \${Math.round(box.width)}x\${Math.round(box.height)}\`)`;
}

describe("the keys editor", { skip: BROWSER_SKIP }, () => {
	for (const [name, viewport] of [
		["desktop", DESKTOP],
		["phone", PHONE],
	] as const) {
		for (const colorScheme of ["light", "dark"] as const)
			it(`opens in its section of the person's settings, Back closing them (${name}, ${colorScheme})`, async () => {
				const browser = await opened(viewport, colorScheme);
				const before = await browser.history();
				await openEditor(browser);
				assert.ok(
					await browser.evaluate(`${EDITOR}.checkVisibility({ visibilityProperty: true, opacityProperty: true })`),
				);
				const frame = await browser.evaluate<readonly number[]>(`(() => {
					const box = document.querySelector("[data-me]").getBoundingClientRect();
					return [box.left, box.width];
				})()`);
				if (name === "phone") assert.deepEqual(frame, [0, 390], "the full width");
				else assert.ok((frame[1] ?? 0) > 1000, `a wide modal: ${frame.join(", ")}`);
				await browser.screenshot(`${SHOTS}commands-keys-${name}-${colorScheme}.png`);
				await browser.back();
				await browser.wait(`document.querySelector("[data-me]") === null`);
				assert.equal((await browser.history()).index, before.index, "back where it started");
				assert.deepEqual(browser.errors, []);
			});

		it(`records a key with real key events; the key then runs its command (${name})`, async () => {
			const browser = await opened(viewport);
			const mod = await modOf(browser);
			await press(browser, EQUAL, mod);
			await browser.wait(`${FONT} !== ""`);
			await openEditor(browser);
			if (name === "phone") {
				await browser.click(`[data-keys-list] [data-key-open="${RESET}"]`);
				await browser.wait(`document.querySelector('[data-key-sheet="${RESET}"]') !== null`);
				await browser.settled(`[data-key-sheet="${RESET}"]`);
			}
			if (name === "desktop") await reveal(browser, `[data-key-add="${RESET}"]`);
			await browser.click(`[data-key-add="${RESET}"]`);
			await browser.wait(`document.activeElement?.hasAttribute("data-key-input") === true`);
			await press(browser, KEY_Y, mod | SHIFT);
			await browser.wait(`document.querySelector("[data-key-input]").value === "mod+shift+y"`);
			await press(browser, ENTER);
			await browser.wait(
				`document.querySelector('[data-command-keys="${RESET}"] [data-key="mod+shift+y"]') !== null`,
			);
			await browser.screenshot(`${SHOTS}commands-keys-added-${name}.png`);
			assert.notEqual(await browser.evaluate(FONT), "", "recording ran nothing");
			// On a phone the command's sheet first, then the settings.
			if (name === "phone") {
				await browser.back();
				await browser.wait(`document.querySelector('[data-key-sheet="${RESET}"]') === null`);
			}
			await browser.back();
			await browser.wait(`document.querySelector("[data-me]") === null`);
			// The focus back in the page's main area once the settings closed: the key goes to the page, not to the
			// settings' scope on its way out.
			await browser.wait(`document.activeElement?.closest('[data-command-scope="main"]') != null`);
			await press(browser, KEY_Y, mod | SHIFT);
			await browser.wait(`${FONT} === ""`);
			assert.deepEqual(browser.errors, []);
		});
	}

	it("lines up a command's many keys on a desktop: Go to tab's caps in one column, each source after them", async () => {
		const browser = await opened(DESKTOP);
		await openEditor(browser);
		await browser.evaluate(
			`document.querySelector('[data-command-keys="${GO_TO_TAB}"]').scrollIntoView({ block: "center" })`,
		);
		await browser.screenshot(`${SHOTS}commands-keys-folded-desktop.png`);
		await browser.click(`[data-command-keys="${GO_TO_TAB}"] [data-keys-fold]`);
		await browser.wait(`document.querySelectorAll('[data-command-keys="${GO_TO_TAB}"] [data-key]').length === 9`);
		const lines = await browser.evaluate<readonly (readonly number[])[]>(`[...document.querySelectorAll(
			'[data-command-keys="${GO_TO_TAB}"] [data-key]')].map((line) => {
			const caps = line.firstElementChild.getBoundingClientRect();
			const source = line.querySelector(":scope > :nth-child(2)").getBoundingClientRect();
			return [caps.left, caps.right, source.left];
		})`);
		assert.equal(lines.length, 9, "a line per key");
		const fold = await browser.evaluate<number>(`(() => {
			const button = document.querySelector('[data-command-keys="${GO_TO_TAB}"] [data-keys-fold]');
			const label = document.createRange();
			label.selectNodeContents(button.firstChild);
			return label.getBoundingClientRect().left;
		})()`);
		assert.equal(fold, lines[0]?.[0], "the disclosure's label starts at the first key");
		await browser.screenshot(`${SHOTS}commands-keys-unfolded-desktop.png`);
		const lefts = new Set(lines.map(([left]) => left));
		assert.equal(lefts.size, 1, `every key's caps in the first column: ${[...lefts].join(", ")}`);
		const rightmost = Math.max(...lines.map(([, right = 0]) => right));
		assert.ok(
			lines.every(([, , source = 0]) => source >= rightmost),
			"every source after the widest caps",
		);
		assert.deepEqual(browser.errors, []);
	});

	it("offers no control smaller than 44 px on a phone", async () => {
		const browser = await opened(PHONE);
		await openEditor(browser);
		assert.deepEqual(await browser.evaluate(smallControls('[data-me-shown="keys"]')), [], "the section's controls");
		await browser.click(`[data-keys-list] [data-key-open="${RESET}"]`);
		await browser.wait(`document.querySelector('[data-key-sheet="${RESET}"]') !== null`);
		await browser.settled(`[data-key-sheet="${RESET}"]`);
		await browser.click(`[data-key-add="${RESET}"]`);
		await browser.wait(`document.querySelector("[data-key-form]") !== null`);
		await browser.screenshot(`${SHOTS}commands-keys-sheet-phone.png`);
		assert.deepEqual(
			await browser.evaluate(smallControls(`[data-key-sheet="${RESET}"]`)),
			[],
			"the sheet's controls",
		);
		assert.deepEqual(browser.errors, []);
	});
});
