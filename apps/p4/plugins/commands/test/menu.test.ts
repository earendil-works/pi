// The command menu in a browser (`menu-hold.tsx`, `menu.tsx`, `menu-parts.tsx`, `go-to.tsx`, `menu-button.tsx`), at
// both widths, light and dark: the bar's button (the chrome's on a phone) opens it over the page, the field focused
// (the whole screen on a phone), and Escape closes it with the focus back on the button; mod+K opens it, the arrows
// move the highlight, Enter runs the highlighted row as a click does (Go to: two notebooks at Global, each opened at its
// address); a row's ⋯ "Change keys…" opens the person's settings at Keyboard shortcuts on its command; Back closes it
// whole, leaving no entry,
// and so does mod+K pressed again. On a desktop the button is among the bar's end items (never folded), on a page the
// chrome draws (Pi's Settings face) and in the coding app; on a phone the frame's first item in the bar. On a phone the coding app has the button at its
// drawer's head, not in the bar: a press closes the drawer, then opens the menu, and a pick goes to the notebook. Skipped without `P4_BROWSER_TESTS=1`
// and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type ThingId, type WorkspaceId } from "@earendil-works/p4/v1";
import { NotesKind } from "@earendil-works/p4/v1/notes";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	BROWSER_SKIP,
	type Browser,
	DESKTOP,
	type OpenedPage,
	openPage,
	owner,
	PHONE,
	SHOTS,
	thingsStore,
	type Viewport,
} from "@earendil-works/p4/v1/testing";
import { piSettings } from "../../../test/page-tools.ts";
import { BY } from "../../../test/things/kind-server.ts";

let page: OpenedPage | undefined;

afterEach(async () => {
	await page?.close(context);
	page = undefined;
});

type Opened = {
	readonly page: OpenedPage;
	/** Where it opened: Pi's Settings face. */
	readonly here: string;
	readonly session: WorkspaceId;
	readonly notes: ThingId;
	readonly plan: ThingId;
};

/** Pi's Settings face (a page the chrome draws) as the owner, with a session and the notebooks "Deploy notes" and "Deploy plan" at Global. */
async function opened(viewport: Viewport, colorScheme: "light" | "dark" = "light"): Promise<Opened> {
	page = await openPage({ plugins: [], as: owner, viewport, colorScheme }, context);
	const store = await thingsStore(page.server.host, context);
	const session = await store.makeWorkspace(
		{ kind: SessionWorkspace.name, workspace: store.pi, name: "Deploy fix", input: {}, by: BY },
		context,
	);
	const notebook = (name: string) =>
		store.make({ kind: NotesKind.name, workspace: store.pi, name, input: {}, by: BY }, context);
	const notes = await notebook("Deploy notes");
	const plan = await notebook("Deploy plan");
	const here = await piSettings(page);
	await page.open(here);
	await page.browser.wait(`document.querySelector("[data-command-menu-button]") !== null`);
	return { page, here, session, notes, plan };
}

/** Presses `key` (its DevTools description) with `modifiers` (Alt 1, Ctrl 2, Meta 4, Shift 8). */
async function press(browser: Browser, key: Key, modifiers = 0): Promise<void> {
	const event = { key: key.key, code: key.code, windowsVirtualKeyCode: key.keyCode, modifiers };
	await browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...event });
	await browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...event });
}

type Key = { readonly key: string; readonly code: string; readonly keyCode: number };

const KEY_K: Key = { key: "k", code: "KeyK", keyCode: 75 };
const DOWN: Key = { key: "ArrowDown", code: "ArrowDown", keyCode: 40 };
const UP: Key = { key: "ArrowUp", code: "ArrowUp", keyCode: 38 };
/** DevTools' modifier bits. */
const CTRL = 2;
const META = 4;

/** `mod`'s modifier bit on `browser`'s device, as the page reads it: Meta on Apple's, Ctrl elsewhere. */
async function modOf(browser: Browser): Promise<number> {
	return (await browser.evaluate<boolean>(`/^(Mac|iPhone|iPad|iPod)/.test(navigator.platform)`)) ? META : CTRL;
}

const OPEN = `document.querySelector("[data-command-menu] input") === document.activeElement`;
const CLOSED = `document.querySelector("[data-command-menu]") === null`;
const GO_TO_SHOWN = `document.querySelector('[data-command-row="Deploy notes"]') !== null && document.querySelector('[data-command-row="Deploy plan"]') !== null`;

/** The highlighted row's title. */
const HIGHLIGHTED = `document.querySelector("[data-command-menu] [data-command-row][data-highlighted]")?.dataset.commandRow`;

/** Waits until the page shows `path` (a full address, or the arrival address it replaces). */
async function at(browser: Browser, path: string): Promise<void> {
	await browser.wait(`location.pathname.endsWith(${JSON.stringify(path)})`);
}

describe("the command menu", { skip: BROWSER_SKIP }, () => {
	for (const [name, viewport] of [
		["desktop", DESKTOP],
		["phone", PHONE],
	] as const) {
		for (const colorScheme of ["light", "dark"] as const)
			it(`opens from the bar's button, Escape closes it, the focus back on the button (${name}, ${colorScheme})`, async () => {
				const { browser } = (await opened(viewport, colorScheme)).page;
				await browser.click("[data-command-menu-button]");
				await browser.wait(OPEN);
				await browser.settled("[data-command-menu]");
				assert.ok(
					await browser.evaluate(
						`document.querySelector("[data-command-menu]").checkVisibility({ visibilityProperty: true, opacityProperty: true })`,
					),
				);
				await browser.screenshot(`${SHOTS}commands-menu-${name}-${colorScheme}.png`);
				if (name === "phone")
					// The whole screen: the dialog reaches the window's four edges.
					assert.deepEqual(
						await browser.evaluate(`(() => {
							const box = document.querySelector("[data-command-menu]").getBoundingClientRect();
							return [box.left, box.top, box.right === innerWidth, box.bottom === innerHeight];
						})()`),
						[0, 0, true, true],
					);
				await browser.type("[data-command-menu] input", "deploy");
				await browser.wait(GO_TO_SHOWN);
				await browser.settled("[data-command-menu]");
				await browser.screenshot(`${SHOTS}commands-go-to-${name}-${colorScheme}.png`);
				await browser.escape();
				await browser.wait(CLOSED);
				await browser.wait(`document.activeElement?.hasAttribute("data-command-menu-button") === true`);
				assert.deepEqual(browser.errors, []);
			});

		it(`mod+K opens it, the arrows move, Enter runs the highlighted row (${name})`, async () => {
			const { page: opening, plan } = await opened(viewport);
			const { browser } = opening;
			const mod = await modOf(browser);
			await press(browser, KEY_K, mod);
			await browser.wait(OPEN);
			await browser.type("[data-command-menu] input", "deploy");
			await browser.wait(GO_TO_SHOWN);
			await browser.wait(`${HIGHLIGHTED} === "Deploy notes"`);
			await press(browser, DOWN);
			await browser.wait(`${HIGHLIGHTED} === "Deploy plan"`);
			await press(browser, UP);
			await browser.wait(`${HIGHLIGHTED} === "Deploy notes"`);
			await press(browser, DOWN);
			await browser.wait(`${HIGHLIGHTED} === "Deploy plan"`);
			await browser.enter();
			await browser.wait(CLOSED);
			await at(browser, `/t/${plan}`);
			assert.deepEqual(browser.errors, []);
		});

		it(`a click on a row runs it (${name})`, async () => {
			const { page: opening, notes } = await opened(viewport);
			const { browser } = opening;
			await browser.click("[data-command-menu-button]");
			await browser.wait(OPEN);
			await browser.type("[data-command-menu] input", "deploy");
			await browser.wait(GO_TO_SHOWN);
			await browser.settled("[data-command-menu]");
			await browser.click('[data-command-row="Deploy notes"]');
			await browser.wait(CLOSED);
			await at(browser, `/t/${notes}`);
			assert.deepEqual(browser.errors, []);
		});

		it(`a row's ⋯ "Change keys…" closes the menu and opens the settings' keys on that command (${name})`, async () => {
			const { browser } = (await opened(viewport)).page;
			const mod = await modOf(browser);
			await press(browser, KEY_K, mod);
			await browser.wait(OPEN);
			await browser.type("[data-command-menu] input", "log key");
			await browser.wait(`document.querySelector('[data-command-more="pi.commands.log-keys"]') !== null`);
			await browser.settled("[data-command-menu]");
			await browser.click('[data-command-more="pi.commands.log-keys"]');
			await browser.click("[data-command-more-popup] [data-command-change-keys]");
			await browser.wait(CLOSED);
			await browser.wait(
				`document.querySelector('[data-me-shown="keys"] [data-keys-only="pi.commands.log-keys"]') !== null`,
			);
			assert.equal(
				await browser.evaluate("new URLSearchParams(location.search).get('modal')"),
				"pi.chrome.me/keys/pi.commands.log-keys",
			);
			await browser.screenshot(`${SHOTS}commands-change-keys-${name}.png`);
			assert.deepEqual(browser.errors, []);
		});

		it(`Back closes it whole, and so does mod+K pressed again (${name})`, async () => {
			const { page: opening, here } = await opened(viewport);
			const { browser } = opening;
			const mod = await modOf(browser);
			const before = await browser.history();
			await press(browser, KEY_K, mod);
			await browser.wait(OPEN);
			assert.equal((await browser.history()).index, before.index + 1, "the menu is one entry");
			await browser.back();
			await browser.wait(CLOSED);
			await at(browser, here);
			assert.equal((await browser.history()).index, before.index);
			await press(browser, KEY_K, mod);
			await browser.wait(OPEN);
			await press(browser, KEY_K, mod);
			await browser.wait(CLOSED);
			assert.equal((await browser.history()).index, before.index);
			assert.deepEqual(browser.errors, []);
		});
	}

	it("on a desktop, the button is among the bar's end items, which never fold: the chrome's, and the coding app's", async () => {
		const { page: opening, session } = await opened(DESKTOP);
		const { browser } = opening;
		const IN_END = `document.querySelectorAll('[data-title-bar-slot="end"] [data-command-menu-button]').length === 1 && document.querySelectorAll("[data-command-menu-button]").length === 1`;
		assert.equal(await browser.evaluate(IN_END), true, "Pi's Settings face: the chrome's end items");
		await opening.open(`/at/w/${session}?app=pi.coding.app`);
		await browser.wait(`document.querySelector("[data-coding-rail-head]") !== null`);
		await browser.wait(IN_END);
		await browser.click("[data-command-menu-button]");
		await browser.wait(OPEN);
		assert.deepEqual(browser.errors, []);
	});

	it("on a phone, the button is the frame's first item in the bar, not among its end items", async () => {
		const { browser } = (await opened(PHONE)).page;
		assert.deepEqual(
			await browser.evaluate(`(() => {
				const items = document.querySelector('[data-title-bar-slot="items"]');
				const first = items.querySelector("[data-title-bar-item]");
				return [first?.querySelector("[data-command-menu-button]") !== null, document.querySelector('[data-title-bar-slot="end"] [data-command-menu-button]') === null];
			})()`),
			[true, true],
		);
		assert.deepEqual(browser.errors, []);
	});

	it("on a phone, the coding app's drawer head has the button: a press closes the drawer, then opens the menu", async () => {
		const { page: opening, session, notes } = await opened(PHONE);
		const { browser } = opening;
		await opening.open(`/at/w/${session}?app=pi.coding.app`);
		await browser.wait(`document.querySelector("[data-coding-rail-open]") !== null`);
		// The bar keeps its room for the screen's title: no menu button there.
		assert.equal(
			await browser.evaluate(`document.querySelector("[data-title-bar] [data-command-menu-button]")`),
			null,
		);
		const before = (await browser.history()).index;
		await browser.click("[data-coding-rail-open]");
		// The drawer slides in: its button is clicked once the drawer stands still.
		await browser.settled("[data-coding-drawer]");
		await browser.settled("[data-coding-drawer] [data-coding-rail-head] [data-command-menu-button]");
		await browser.screenshot(`${SHOTS}commands-coding-drawer-phone.png`);
		await browser.click("[data-coding-drawer] [data-coding-rail-head] [data-command-menu-button]");
		await browser.wait(OPEN);
		await browser.wait(`document.querySelector("[data-coding-drawer]") === null`);
		assert.equal((await browser.history()).index, before + 1, "the drawer's entry left, the menu's taken");
		await browser.type("[data-command-menu] input", "deploy notes");
		await browser.wait(`document.querySelector('[data-command-row="Deploy notes"]') !== null`);
		await browser.settled("[data-command-menu]");
		await browser.click('[data-command-row="Deploy notes"]');
		await browser.wait(CLOSED);
		await at(browser, `/t/${notes}`);
		assert.deepEqual(browser.errors, []);
	});
});
