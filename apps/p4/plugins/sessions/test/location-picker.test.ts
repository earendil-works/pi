// The folder picker (`location-picker.tsx`) and its location page in the command menu (`location-page.tsx`) in a
// browser on the real server, at the phone's and the desktop's widths (one scheme: the looks assert the same): the
// start screen's pill names just the folder ("a scratch folder", the first choice, then "code") while This device is
// the only machine, its full path (a scratch folder: what it is) its description and, on a desktop, its tooltip; a press
// opens the command menu on the location page (its one history entry), the field focused, its chips the page's title
// and the machine: New scratch folder, Home with the home's full path, the person's recent folders there and Browse…; words search the machine's folders (Backspace editing the
// query, the chips kept); a path typed lists its folder's subfolders under "Use", the arrows and Tab going into the
// highlighted one (its path typed), Enter on "Use ~/code/" picking it and closing the menu (its entry traversed back),
// the pill then reading "code"; Browse… lists the subfolders of the folder shown; Backspace in the empty
// field takes the machine's chip away (the machines), then the page (the root page, the field focused again), Escape
// closing the menu whole; a recent folder picks at a press, and so does New scratch folder; on a phone Back closes the
// menu, the address kept.
// Screenshots of each state go to `SHOTS`. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/p4/v1";
import { MachineV1, ThisDevice } from "@earendil-works/p4/v1/environments";
import { makeWorkspace, OneThing, Things } from "@earendil-works/p4/v1/server";
import {
	BROWSER_SKIP,
	type Browser,
	DESKTOP,
	ids,
	type OpenedPage,
	openPage,
	owner,
	PHONE,
	SHOTS,
	type Viewport,
	within,
} from "@earendil-works/p4/v1/testing";
import { type HistoryMove, historyMoves, recordHistory } from "../../../test/page-tools.ts";
import { SessionWorkspace } from "../contract.ts";

/** The start screen's pill. */
const PILL = "[data-coding-start] [data-sessions-location]";

/** What the pill says of a scratch folder where it would say a folder's full path. */
const SCRATCH_NOTE = "A new empty folder, made for each session";

/** The pill's words. */
const PILL_TEXT = `document.querySelector(${JSON.stringify(PILL)})?.textContent`;

/** Asserts the page's history calls since `since` are `calls`; answers how many there are so far. */
async function moved(page: OpenedPage, since: number, calls: readonly HistoryMove[], flow: string): Promise<number> {
	const moves = await historyMoves(page);
	assert.deepEqual(moves.slice(since), calls, flow);
	return moves.length;
}

/** A page signed in as the owner, at `viewport` in `scheme`, its home holding `code/pi` and `code/webshop`. */
async function picking(viewport: Viewport, scheme: "light" | "dark", test: (page: OpenedPage) => Promise<void>) {
	const page = await openPage({ plugins: [], as: owner, viewport, colorScheme: scheme }, context);
	try {
		for (const folder of ["code/pi", "code/webshop", "notes"])
			await mkdir(join(page.server.home, folder), { recursive: true });
		await recordHistory(page);
		await page.open("/?app=pi.coding.app");
		await test(page);
		assert.deepEqual(page.browser.errors, []);
		assert.deepEqual(page.server.errors, []);
	} finally {
		await page.close(context);
	}
}

/** Presses `key` (its DevTools description) in the focused element. */
async function press(browser: Browser, key: Key): Promise<void> {
	const event = { key: key.key, code: key.code, windowsVirtualKeyCode: key.keyCode, commands: key.commands };
	await browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...event });
	await browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...event });
}

/** A key as DevTools takes it, with the editing commands its press runs in a field (Backspace's). */
type Key = { readonly key: string; readonly code: string; readonly keyCode: number; readonly commands?: string[] };

const DOWN: Key = { key: "ArrowDown", code: "ArrowDown", keyCode: 40 };
const TAB: Key = { key: "Tab", code: "Tab", keyCode: 9 };
const BACKSPACE: Key = { key: "Backspace", code: "Backspace", keyCode: 8, commands: ["deleteBackward"] };

/** The menu open, its field focused. */
const OPEN = `document.querySelector("[data-command-menu] input") === document.activeElement`;
const CLOSED = `document.querySelector("[data-command-menu]") === null`;

/** The menu's rows by their titles, joined by `|`. */
const ROWS = `Array.from(document.querySelectorAll("[data-command-menu] [data-command-row]"), (row) => row.dataset.commandRow).join("|")`;

/** The field's chips, each its kind and label, joined by `|`. */
const CHIPS = `Array.from(document.querySelectorAll("[data-command-menu] [data-command-chip]"), (chip) => chip.dataset.commandChip + ":" + chip.textContent).join("|")`;

/** The highlighted row's title. */
const HIGHLIGHTED = `document.querySelector("[data-command-menu] [data-command-row][data-highlighted]")?.dataset.commandRow`;

/** The field's query. */
const QUERY = `document.querySelector("[data-command-menu] input")?.value`;

/** Waits until `expression` (a page expression) is `value`. */
async function is(page: OpenedPage, expression: string, value: string): Promise<void> {
	await page.browser.wait(`(${expression}) === ${JSON.stringify(value)}`);
}

/** The text of the first element `selector` finds, once it is there. */
async function textOf(page: OpenedPage, selector: string): Promise<string> {
	await page.browser.wait(`document.querySelector(${JSON.stringify(selector)}) !== null`);
	return page.browser.evaluate<string>(`document.querySelector(${JSON.stringify(selector)}).textContent`);
}

/** Waits for the pill's description (a screen reader's and a touch screen's way to it) to be `path`, the full path. */
async function describedAs(page: OpenedPage, path: string): Promise<void> {
	await page.browser.wait(
		`document.getElementById(document.querySelector(${JSON.stringify(PILL)})?.getAttribute("aria-describedby") ?? "")?.textContent === ${JSON.stringify(path)}`,
	);
}

/** Rests the pointer on the pill and waits for its tooltip to show `path`, the folder's full path. */
async function tipShows(page: OpenedPage, path: string): Promise<void> {
	const box = await page.browser.box(PILL);
	await page.browser.call("Input.dispatchMouseEvent", {
		type: "mouseMoved",
		x: box.x + box.width / 2,
		y: box.y + box.height / 2,
	});
	await page.browser.wait(
		`document.querySelector("[data-sessions-location-tip]")?.textContent === ${JSON.stringify(path)}`,
	);
}

/** A session the owner made in Pi at `folder` of This device: its folder is their recent one there. */
async function madeAt(page: OpenedPage, folder: string): Promise<void> {
	const { host, home } = page.server;
	await host.root(async (ctx) => {
		const device = await until(
			(await ctx.get(OneThing, { kind: ThisDevice.name })).thing,
			(id) => id !== "",
			within("This device", ctx),
		);
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const by = (await owner(page.server, ctx)).person;
		const location = { machine: ids.thing(device, MachineV1), folder: ids.folder(join(home, folder)) };
		await makeWorkspace(
			things,
			SessionWorkspace,
			{
				workspace: pi,
				name: folder,
				input: { location: { kind: "folder", location } },
				by: { kind: "person", person: by },
			},
			ctx,
		);
	}, context);
}

describe("the folder picker", { skip: BROWSER_SKIP }, () => {
	for (const [viewport, scheme] of [
		[PHONE, "light"],
		[DESKTOP, "light"],
	] as const) {
		const look = `${viewport.phone ? "phone" : "desktop"}, ${scheme}`;
		it(`picks a folder: a search, a path typed, Tab into a folder, Enter on Use, a recent one (${look})`, async () => {
			await picking(viewport, scheme, async (page) => {
				const { browser } = page;
				const { home } = page.server;
				await madeAt(page, "code/webshop");
				const name = `${viewport.phone ? "phone" : "desktop"}-${scheme}`;
				assert.equal(
					await textOf(page, PILL),
					"a scratch folder",
					"the pill names only the folder on a one-machine Pi: a scratch folder, the first choice",
				);
				await browser.screenshot(join(SHOTS, `location-${name}-1-pill.png`));
				await describedAs(page, SCRATCH_NOTE);
				if (!viewport.phone) await tipShows(page, SCRATCH_NOTE);
				const before = await browser.history();
				let seen = (await historyMoves(page)).length;
				await browser.click(PILL);
				await browser.wait(OPEN);
				await is(page, CHIPS, "page:Change location|own:This device");
				await is(page, ROWS, "New scratch folder|Home|~/code/webshop|Browse…");
				seen = await moved(page, seen, ["pushState"], "the menu opened, one entry");
				assert.match(
					await textOf(page, '[data-command-row="Home"]'),
					new RegExp(`Home${home}`),
					"Home with the home's full path",
				);
				await browser.screenshot(join(SHOTS, `location-${name}-2-page.png`));
				await browser.type("[data-command-menu] input", "pi");
				await browser.wait(`(${ROWS}).split("|").includes("~/code/pi")`);
				await browser.screenshot(join(SHOTS, `location-${name}-3-search.png`));
				await press(browser, BACKSPACE);
				await press(browser, BACKSPACE);
				await is(page, QUERY, "");
				await is(page, CHIPS, "page:Change location|own:This device");
				await browser.type("[data-command-menu] input", "~/co");
				await is(page, ROWS, "Use ~/co|~/code");
				await is(page, HIGHLIGHTED, "Use ~/co");
				await press(browser, DOWN);
				await is(page, HIGHLIGHTED, "~/code");
				await press(browser, TAB);
				await is(page, QUERY, "~/code/");
				await browser.wait(OPEN);
				await is(page, ROWS, "Use ~/code/|~/code/pi|~/code/webshop");
				await browser.screenshot(join(SHOTS, `location-${name}-4-path.png`));
				seen = await moved(page, seen, [], "typing and going on move nothing");
				await is(page, HIGHLIGHTED, "Use ~/code/");
				await browser.enter();
				await browser.wait(CLOSED);
				seen = await moved(page, seen, ["traverseTo"], "a pick closes the menu");
				// The pick runs once the menu's close landed, and places the folder first: the pill reads it after.
				await is(page, PILL_TEXT, "code");
				await browser.screenshot(join(SHOTS, `location-${name}-5-picked.png`));
				// Browse… lists the subfolders of the folder shown; Backspace then takes the chips away, one by one.
				await browser.click(PILL);
				await browser.wait(OPEN);
				await browser.settled('[data-command-row="Browse…"]');
				await browser.click('[data-command-row="Browse…"]');
				await is(page, QUERY, "~/code/");
				await is(page, ROWS, "Use ~/code/|~/code/pi|~/code/webshop");
				for (let at = 0; at < "~/code/".length; at++) await press(browser, BACKSPACE);
				await is(page, QUERY, "");
				await press(browser, BACKSPACE);
				await is(page, CHIPS, "page:Change location");
				await is(page, ROWS, "This device");
				await press(browser, BACKSPACE);
				await is(page, CHIPS, "");
				await browser.wait(OPEN);
				await browser.escape();
				await browser.wait(CLOSED);
				assert.equal((await browser.history()).index, before.index, "Escape closed the menu whole");
				await browser.click(PILL);
				await browser.wait(OPEN);
				await browser.settled('[data-command-row="~/code/webshop"]');
				await browser.click('[data-command-row="~/code/webshop"]');
				await browser.wait(CLOSED);
				await is(page, PILL_TEXT, "webshop");
				await describedAs(page, join(home, "code", "webshop"));
				if (!viewport.phone) await tipShows(page, join(home, "code", "webshop"));
				// A new scratch folder again: the first row on the machine.
				await browser.click(PILL);
				await browser.wait(OPEN);
				await browser.settled('[data-command-row="New scratch folder"]');
				await browser.click('[data-command-row="New scratch folder"]');
				await browser.wait(CLOSED);
				await is(page, PILL_TEXT, "a scratch folder");
			});
		});
	}

	it("closes on the phone's Back, the address kept (phone)", async () => {
		await picking(PHONE, "light", async (page) => {
			const { browser } = page;
			await textOf(page, PILL);
			const address = await browser.evaluate<string>("location.pathname + location.search");
			await browser.click(PILL);
			await browser.wait(OPEN);
			await browser.back();
			await browser.wait(CLOSED);
			assert.equal(await browser.evaluate<string>("location.pathname + location.search"), address);
		});
	});
});
