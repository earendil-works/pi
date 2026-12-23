// The key dispatcher in a real page at desktop (`src/api/v1/web/key-dispatch.ts`, its rules case by
// case: `key-dispatch.component.test.tsx`), on the commands probe (`test/plugins/commands-probe/`) with real key presses
// (DevTools input, on this machine's platform): in two panes the focus's session gets Cmd+T (Ctrl+T off a Mac), a
// terminal its Clear on Anna's Cmd+K; a two-step key shows its hint, drawn and visible, and completes; a sheet's
// (`SheetFrame`) save runs over the view, whose commands it shuts out; typing in the composer still types (the
// dispatcher leaves plain keys in a field alone); and with the page-level commands off, Cmd+K does nothing while the
// view's own keys run. Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	BROWSER_SKIP,
	type Browser,
	DESKTOP,
	ids,
	type OpenedPage,
	openPage,
} from "@earendil-works/pi-roam/v1/testing";

const PROBE = "test/plugins/commands-probe";
const ANNA = { kind: "person", person: ids.person("anna"), name: "Anna" } as const;

let page: OpenedPage | undefined;

afterEach(async () => {
	const errors = page === undefined ? [] : [...page.browser.errors, ...page.server.errors];
	await page?.close(context);
	page = undefined;
	assert.deepEqual(errors, [], "the page and the server reported nothing");
});

/** The probe at `query` as Anna on a desktop, its rules there; answers its browser and whether it runs on a Mac. */
async function probe(query: string): Promise<{ readonly browser: Browser; readonly apple: boolean }> {
	// The commands plugin left out: the probe's key rules (Anna's) are the page's, its first contribution.
	page = await openPage({ plugins: [PROBE], leaveOut: ["chrome", "commands"], as: ANNA, viewport: DESKTOP }, context);
	await page.open(`/w/pi?${query}`);
	await page.browser.wait(`document.querySelector('[data-commands-probe="ready"] [data-open-bare]') !== null`);
	const apple = await page.browser.evaluate<boolean>(`/^(Mac|iPhone|iPad|iPod)/.test(navigator.platform)`);
	return { browser: page.browser, apple };
}

/** DevTools' modifier bits. */
const ALT = 1;
const CTRL = 2;
const META = 4;

/** Presses a letter key (`letter`, lower case) with `modifiers` (DevTools' bits) in `selector`'s element, focused. */
async function press(browser: Browser, selector: string, letter: string, modifiers: number): Promise<void> {
	await browser.evaluate(`document.querySelector(${JSON.stringify(selector)}).focus()`);
	const key = {
		key: letter,
		code: `Key${letter.toUpperCase()}`,
		windowsVirtualKeyCode: letter.toUpperCase().charCodeAt(0),
		modifiers,
	};
	const typing = (modifiers & (CTRL | META | ALT)) === 0;
	await browser.call("Input.dispatchKeyEvent", {
		type: typing ? "keyDown" : "rawKeyDown",
		...key,
		...(typing ? { text: letter } : {}),
	});
	await browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...key });
}

/** What ran so far, in the page. */
function ran(browser: Browser): Promise<readonly string[]> {
	return browser.evaluate<readonly string[]>("[...commandsProbe.ran]");
}

describe("the dispatcher in a page", { skip: BROWSER_SKIP }, () => {
	it("runs the focus's session's New terminal, a terminal's Clear, and a two-step key with its hint shown", async () => {
		const { browser, apple } = await probe("probe=panes");
		const mod = apple ? META : CTRL;
		await press(browser, '[data-composer="right"]', "t", mod);
		await press(browser, '[data-composer="left"]', "t", mod);
		await press(browser, '[data-terminal="right"]', "k", mod);
		assert.deepEqual(await ran(browser), ["new-terminal right", "new-terminal left", "clear right"]);
		await press(browser, '[data-button="left"]', "j", mod);
		await browser.wait(
			`document.querySelector("[data-key-pending]")?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`,
		);
		assert.match(await browser.text("[data-key-pending]"), /^(⌘J|Ctrl\+J) was pressed, waiting for the next key$/);
		await press(browser, '[data-button="left"]', "s", mod);
		assert.deepEqual((await ran(browser)).at(-1), "save-all left");
		await browser.wait(`document.querySelector("[data-key-pending]") === null`);
	});

	it("leaves typing in the composer to it, and runs nothing for it", async () => {
		const { browser } = await probe("probe=session");
		await press(browser, '[data-composer="session"]', "t", 0);
		await press(browser, '[data-composer="session"]', "k", 0);
		await browser.wait(`document.querySelector('[data-composer="session"]').textContent === "tk"`);
		assert.deepEqual(await ran(browser), []);
	});

	it("runs a sheet's save over the view, and shuts the view's commands out", async () => {
		const { browser, apple } = await probe("probe=session");
		const mod = apple ? META : CTRL;
		await browser.click("[data-open-sheet]");
		await browser.settled('[data-field="sheet"]');
		await browser.evaluate(`document.querySelector('[data-field="sheet"]').focus()`);
		for (const type of ["rawKeyDown", "keyUp"] as const)
			await browser.call("Input.dispatchKeyEvent", {
				type,
				key: "Enter",
				code: "Enter",
				windowsVirtualKeyCode: 13,
				modifiers: mod,
			});
		await press(browser, '[data-field="sheet"]', "t", mod);
		assert.deepEqual(await ran(browser), ["save sheet"]);
	});

	it("with the page-level commands off, Cmd+K runs nothing while the view's own keys run", async () => {
		const { browser, apple } = await probe("probe=session&kiosk");
		const mod = apple ? META : CTRL;
		await press(browser, '[data-composer="session"]', "k", mod);
		await press(browser, '[data-composer="session"]', "t", mod);
		assert.deepEqual(await ran(browser), ["new-terminal session"]);
	});
});
