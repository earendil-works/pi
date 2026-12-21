// The command menu in a browser (`menu-hold.tsx`, `menu.tsx`, `menu-parts.tsx`, `go-to.tsx`, `menu-button.tsx`), at
// both widths, light and dark: mod+K opens it over the page, the field focused (a bottom drawer on a phone), and
// Escape closes it with the focus back where it was; the arrows move the highlight, Enter runs the highlighted row as
// a click does (Go to: two documents at Global, each opened at its address); a row's ⋯ "Change keys…" opens the
// person's settings at Keyboard shortcuts on its command; Back closes it whole, leaving no entry, and so does mod+K
// pressed again. The title bar holds no button of the menu's, on a page the chrome draws (Pi's Settings face) and in
// the coding app, at both widths. On a phone the coding app has the button at its drawer's header. A press closes the
// drawer, then opens the menu, and a pick goes to the document. Skipped without `PI_ROAM_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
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
} from "@earendil-works/pi-roam/v1/testing";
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
	readonly checklist: ThingId;
	readonly plan: ThingId;
};

/** Pi's Settings face (a page the chrome draws) as the owner, with a session and the documents "Deploy checklist" and "Deploy plan" at Global. */
async function opened(viewport: Viewport, colorScheme: "light" | "dark" = "light"): Promise<Opened> {
	page = await openPage({ plugins: [], as: owner, viewport, colorScheme }, context);
	const store = await thingsStore(page.server.host, context);
	const session = await store.makeWorkspace(
		{ kind: SessionWorkspace.name, workspace: store.pi, name: "Deploy fix", input: {}, by: BY },
		context,
	);
	const makeDocument = (name: string) =>
		store.make({ kind: DocumentKind.name, workspace: store.pi, name, input: {}, by: BY }, context);
	const checklist = await makeDocument("Deploy checklist");
	const plan = await makeDocument("Deploy plan");
	const here = await piSettings(page);
	await page.open(here);
	await page.browser.wait(`document.querySelector("[data-account]") !== null`);
	return { page, here, session, checklist, plan };
}

/** Presses `key` (its DevTools description) with `modifiers` (Alt 1, Ctrl 2, Meta 4, Shift 8). */
async function press(browser: Browser, key: Key, modifiers = 0): Promise<void> {
	const event = { key: key.key, code: key.code, windowsVirtualKeyCode: key.keyCode, modifiers };
	await browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...event });
	await browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...event });
}

type Key = { readonly key: string; readonly code: string; readonly keyCode: number };

const KEY_K: Key = { key: "k", code: "KeyK", keyCode: 75 };
const TAB: Key = { key: "Tab", code: "Tab", keyCode: 9 };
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
const GO_TO_SHOWN = `document.querySelector('[data-command-row="Deploy checklist"]') !== null && document.querySelector('[data-command-row="Deploy plan"]') !== null`;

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
			it(`mod+K opens it over the page, Escape closes it, the focus back where it was (${name}, ${colorScheme})`, async () => {
				const { browser } = (await opened(viewport, colorScheme)).page;
				// The focus on the account's link as the menu opens: it goes back there.
				await browser.evaluate(`document.querySelector("[data-account]").focus()`);
				await press(browser, KEY_K, await modOf(browser));
				await browser.wait(OPEN);
				await browser.settled("[data-command-menu]");
				assert.ok(
					await browser.evaluate(
						`document.querySelector("[data-command-menu]").checkVisibility({ visibilityProperty: true, opacityProperty: true })`,
					),
				);
				await browser.screenshot(`${SHOTS}commands-menu-${name}-${colorScheme}.png`);
				if (name === "phone") {
					const box = await browser.box("[data-command-menu]");
					assert.ok(box.y > 0 && Math.abs(box.y + box.height - viewport.height) < 1, "a bottom drawer");
					assert.equal(box.width, viewport.width);
				}
				assert.ok(
					await browser.evaluate(`(() => {
						const rows = document.querySelectorAll("[data-command-group] [data-command-row]");
						return rows.length > 0 && [...rows].every(
							row => row.querySelector(":scope > [aria-hidden] > svg")?.getBoundingClientRect().width > 0
						);
					})()`),
					"every command has a visible icon",
				);
				const row = await browser.box("[data-command-row][data-highlighted]");
				const more = await browser.box("[data-command-row][data-highlighted] + [data-command-more]");
				assert.ok(row.x + row.width >= more.x + more.width, "the highlight extends behind the menu button");
				if (name === "phone") assert.deepEqual([more.width, more.height], [32, 32], "the default icon button");
				const visible = `document.querySelector("[data-command-more]").checkVisibility({ opacityProperty: true })`;
				assert.equal(await browser.evaluate(visible), name === "phone");
				if (name === "desktop") {
					await browser.call("Input.dispatchMouseEvent", {
						type: "mouseMoved",
						x: row.x + row.width / 2,
						y: row.y + row.height / 2,
					});
					await browser.wait(visible);
					await browser.screenshot(`${SHOTS}commands-hover-${name}-${colorScheme}.png`);
					await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 0, y: 0 });
					await browser.wait(`!${visible}`);
				}
				await browser.type("[data-command-menu] input", "deploy");
				await browser.wait(GO_TO_SHOWN);
				await browser.wait(`document.querySelector('[data-command-row="Deploy fix"]') !== null`);
				assert.equal(await browser.evaluate('document.querySelector("[data-command-group]")'), null);
				await browser.settled("[data-command-menu]");
				assert.ok(
					await browser.evaluate(`[...document.querySelectorAll("[data-command-row]")].every((row) => {
						const icon = row.querySelector("svg").getBoundingClientRect();
						const label = row.querySelector("[data-command-label]");
						const box = label.getBoundingClientRect();
						const line = parseFloat(getComputedStyle(label).lineHeight);
						return icon.right < box.left && Math.abs(icon.top + icon.height / 2 - box.top - line / 2) < 1;
					})`),
					"each result icon is aligned with the first line of its label",
				);
				await browser.screenshot(`${SHOTS}commands-go-to-${name}-${colorScheme}.png`);
				await browser.escape();
				await browser.wait(CLOSED);
				await browser.wait(`document.activeElement?.hasAttribute("data-account") === true`);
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
			await browser.wait(`${HIGHLIGHTED} === "Deploy checklist"`);
			await press(browser, DOWN);
			await browser.wait(`${HIGHLIGHTED} === "Deploy plan"`);
			await press(browser, UP);
			await browser.wait(`${HIGHLIGHTED} === "Deploy checklist"`);
			await press(browser, DOWN);
			await browser.wait(`${HIGHLIGHTED} === "Deploy plan"`);
			await browser.enter();
			await browser.wait(CLOSED);
			await at(browser, `/t/${plan}`);
			assert.deepEqual(browser.errors, []);
		});

		it(`a click on a row runs it (${name})`, async () => {
			const { page: opening, checklist } = await opened(viewport);
			const { browser } = opening;
			await press(browser, KEY_K, await modOf(browser));
			await browser.wait(OPEN);
			await browser.type("[data-command-menu] input", "deploy");
			await browser.wait(GO_TO_SHOWN);
			await browser.settled("[data-command-menu]");
			await browser.click('[data-command-row="Deploy checklist"]');
			await browser.wait(CLOSED);
			await at(browser, `/t/${checklist}`);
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

	for (const [name, viewport] of [
		["desktop", DESKTOP],
		["phone", PHONE],
	] as const)
		it(`holds no button of the menu's in the title bar, on Pi's Settings face and in the coding app (${name})`, async () => {
			const { page: opening, session } = await opened(viewport);
			const { browser } = opening;
			const NONE = `document.querySelector("[data-title-bar] [data-command-menu-button]") === null`;
			assert.equal(await browser.evaluate(NONE), true, "Pi's Settings face");
			await opening.open(`/at/w/${session}?app=pi.coding.app`);
			await browser.wait(`document.querySelector("[data-coding-app]") !== null`);
			await browser.wait(`document.querySelector("[data-title-bar] [data-account]") !== null`);
			assert.equal(await browser.evaluate(NONE), true, "the coding app");
			assert.deepEqual(browser.errors, []);
		});

	it("Enter on a focused ⋯ opens that menu instead of running the highlighted command", async () => {
		const { browser } = (await opened(DESKTOP)).page;
		await press(browser, KEY_K, await modOf(browser));
		await browser.wait(OPEN);
		await browser.settled("[data-command-menu]");
		const second = `document.querySelectorAll("[data-command-more]")[1]`;
		// Tab through the form and the first two rows. The scroll area can itself be a tab stop.
		for (let step = 0; step < 6; step++) {
			await press(browser, TAB);
			if (await browser.evaluate(`document.activeElement === ${second}`)) break;
		}
		assert.equal(await browser.evaluate(`document.activeElement === ${second}`), true);
		assert.equal(await browser.evaluate(`${second}.checkVisibility({ opacityProperty: true })`), true);
		await browser.enter();
		await browser.wait(`document.querySelector("[data-command-change-keys]") !== null`);
		assert.equal(await browser.evaluate(`${second}.getAttribute("aria-expanded")`), "true");
		assert.deepEqual(browser.errors, []);
	});

	it("moving directly between ⋯ buttons highlights the command under the pointer", async () => {
		const { browser } = (await opened(DESKTOP)).page;
		await press(browser, KEY_K, await modOf(browser));
		await browser.wait(OPEN);
		await browser.settled("[data-command-menu]");
		const buttons = await browser.evaluate<{ x: number; y: number }[]>(`
			[...document.querySelectorAll("[data-command-more]")].slice(0, 2).map(button => {
				const { x, y, width, height } = button.getBoundingClientRect();
				return { x: x + width / 2, y: y + height / 2 };
			})
		`);
		assert.equal(buttons.length, 2);
		for (const [index, point] of buttons.entries()) {
			await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
			await browser.wait(`document.querySelector("[data-command-row][data-highlighted] + [data-command-more]") ===
				document.querySelectorAll("[data-command-more]")[${index}]`);
		}
		assert.deepEqual(browser.errors, []);
	});

	it("a swipe down dismisses the phone drawer and its history entry", async () => {
		const { browser } = (await opened(PHONE)).page;
		const before = (await browser.history()).index;
		await press(browser, KEY_K, await modOf(browser));
		await browser.wait(OPEN);
		await browser.settled("[data-command-menu]");
		const handle = await browser.box("[data-command-handle]");
		const x = handle.x + handle.width / 2;
		await browser.swipe(x, handle.y + handle.height / 2, x, PHONE.height - 1);
		await browser.wait(CLOSED);
		assert.equal((await browser.history()).index, before);
		assert.deepEqual(browser.errors, []);
	});

	it("opens the command menu from the phone drawer after closing it", async () => {
		const { page: opening, session, checklist } = await opened(PHONE);
		const { browser } = opening;
		await opening.open(`/at/w/${session}?app=pi.coding.app`);
		await browser.wait(`document.querySelector("[data-coding-rail-open]") !== null`);
		const before = (await browser.history()).index;
		await browser.click("[data-coding-rail-open]");
		// The drawer slides in: its button is clicked once the drawer stands still.
		await browser.settled("[data-coding-drawer]");
		const button = "[data-coding-drawer] [data-coding-rail-actions] [data-command-menu-button]";
		await browser.settled(button);
		await browser.screenshot(`${SHOTS}commands-coding-drawer-phone.png`);
		await browser.click(button);
		await browser.wait(OPEN);
		await browser.wait(`document.querySelector("[data-coding-drawer]") === null`);
		assert.equal((await browser.history()).index, before + 1, "the drawer's entry left, the menu's taken");
		await browser.wait(`document.querySelector('[data-command-row="Show sidebar"]') !== null`);
		await browser.type("[data-command-menu] input", "deploy checklist");
		await browser.wait(`document.querySelector('[data-command-row="Deploy checklist"]') !== null`);
		await browser.settled("[data-command-menu]");
		await browser.click('[data-command-row="Deploy checklist"]');
		await browser.wait(CLOSED);
		await at(browser, `/t/${checklist}`);
		assert.deepEqual(browser.errors, []);
	});
});
