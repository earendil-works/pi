// The folder picker (`location-picker.tsx`) and its location page in the command menu (`location-page.tsx`) in a
// browser on the real server, at the phone's and the desktop's widths (one scheme: the looks assert the same), on the
// start screen of a project working in `~/notes`: no pill while the project's own folder is chosen, its "Change folder"
// opening the command menu on the location page (its one history entry), the field focused, its chips its title
// ("Change folder"), the machine and the base folder: the project's folder in a group of its own, then Scratch folder,
// Home with the home's full path, the person's recent folders there and Browse…; once Backspace removes the base
// folder's chip, words search below the home (Backspace editing the query, the remaining chips kept); a path typed
// lists its folder's subfolders under "Use" (a path not there after them as "Create"), the arrows and Tab going into
// the highlighted one (its path typed), Enter on "Use ~/code/" picking it and closing the menu (its entry traversed
// back), the pill then naming the folder below the home ("~/code", no machine on This device), its full path its
// description and, on a desktop, its tooltip; Browse… lists the subfolders of the folder shown; Backspace in the empty
// field takes the base folder's chip away, then the machine's (the machines), then the page (the root page, the field
// focused again), Escape closing the menu whole; a recent folder below the base shows by its relative path and picks at
// a press, and so does Scratch folder ("a scratch folder"); the project's own folder, offered first in a group of its
// own, picks it back ("Change folder" again); on a phone Back closes the menu, the address kept. Screenshots of each
// state go to `SHOTS`. A desktop search keeps its rows in place but inert until the next search answers.
// Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { MachineV1, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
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
} from "@earendil-works/pi-roam/v1/testing";
import {
	gatedFrames,
	gateFrames,
	type HistoryMove,
	historyMoves,
	recordFrames,
	recordHistory,
	releaseFrames,
} from "../../../test/page-tools.ts";
import { SessionWorkspace } from "../contract.ts";

/** The start screen's pill. */
const PILL = "[data-coding-project] [data-sessions-location]";

/** "Change folder" beside the project while it works in its own folder. */
const CHANGE = "[data-coding-project] [data-coding-start-change-folder]";

/** The pill's words. */
const PILL_TEXT = `document.querySelector(${JSON.stringify(PILL)})?.textContent`;

/** Asserts the page's history calls since `since` are `calls`; answers how many there are so far. */
async function moved(page: OpenedPage, since: number, calls: readonly HistoryMove[], flow: string): Promise<number> {
	const moves = await historyMoves(page);
	assert.deepEqual(moves.slice(since), calls, flow);
	return moves.length;
}

/**
 * A page signed in as the owner, at `viewport` in `scheme`, its home holding `code/pi`, `code/webshop` and `notes`, on
 * the start screen of a project working in `~/notes`.
 */
async function picking(viewport: Viewport, scheme: "light" | "dark", test: (page: OpenedPage) => Promise<void>) {
	const page = await openPage({ plugins: [], as: owner, viewport, colorScheme: scheme }, context);
	try {
		for (const folder of ["code/pi", "code/webshop", "notes"])
			await mkdir(join(page.server.home, folder), { recursive: true });
		const project = await madeProject(page, "notes");
		await recordFrames(page);
		await recordHistory(page);
		await page.open(`/at/w/${project}?app=pi.coding.app`);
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

/** A pointer press that can start on a disabled row and finish after the next listing arrives. */
async function pressRow(browser: Browser, title: string) {
	const row = await browser.box(`[data-command-row="${title}"]`);
	const click = { x: row.x + row.width / 2, y: row.y + row.height / 2, button: "left", clickCount: 1 };
	await browser.call("Input.dispatchMouseEvent", { type: "mousePressed", ...click, buttons: 1 });
	return () => browser.call("Input.dispatchMouseEvent", { type: "mouseReleased", ...click, buttons: 0 });
}

/** A key as DevTools takes it, with the editing commands its press runs in a field (Backspace's). */
type Key = { readonly key: string; readonly code: string; readonly keyCode: number; readonly commands?: string[] };

const DOWN: Key = { key: "ArrowDown", code: "ArrowDown", keyCode: 40 };
const UP: Key = { key: "ArrowUp", code: "ArrowUp", keyCode: 38 };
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

/** A project the owner made in Pi working in `folder` of This device. */
async function madeProject(page: OpenedPage, folder: string): Promise<WorkspaceId> {
	const { host, home } = page.server;
	return await host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const by = (await owner(page.server, ctx)).person;
		const { workspace } = await makeWorkspace(
			things,
			Project,
			{ workspace: pi, name: "Notes", input: { folder: join(home, folder) }, by: { kind: "person", person: by } },
			ctx,
		);
		return workspace;
	}, context);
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
				// The project's own folder: no pill, "Change folder" beside the project.
				await textOf(page, CHANGE);
				assert.equal(
					await browser.evaluate<boolean>(`document.querySelector(${JSON.stringify(PILL)}) === null`),
					true,
				);
				await browser.screenshot(join(SHOTS, `location-${name}-1-pill.png`));
				const before = await browser.history();
				let seen = (await historyMoves(page)).length;
				await browser.click(CHANGE);
				await browser.wait(OPEN);
				await is(page, CHIPS, "page:Change folder|own:This device|own:notes");
				// The project's own folder first, in a group of its own (checked: chosen now), then the machine's.
				await is(page, ROWS, "~/notes|Scratch folder|Home|~/code/webshop|Browse…");
				seen = await moved(page, seen, ["pushState"], "the menu opened, one entry");
				assert.match(
					await textOf(page, '[data-command-row="Home"]'),
					new RegExp(`Home${home}`),
					"Home with the home's full path",
				);
				await browser.settled("[data-command-close]");
				const field = await browser.box("[data-command-menu] input");
				const close = await browser.box("[data-command-close]");
				const first = await browser.box("[data-command-chip]");
				assert.ok(
					Math.abs(close.y + close.height / 2 - (field.y + field.height / 2)) < 1,
					"Close stays beside the query",
				);
				if (viewport.phone) {
					assert.ok(field.width > viewport.width / 2, "the folder chips leave room to type a path");
					assert.ok(first.y + first.height <= field.y, "the chips sit above the field");
				} else {
					assert.ok(
						first.x + first.width < field.x &&
							Math.abs(first.y + first.height / 2 - (field.y + field.height / 2)) < 1,
						"chips precede the desktop query",
					);
				}
				await browser.screenshot(join(SHOTS, `location-${name}-2-page.png`));
				// Search below the home: code/pi is outside the project's notes folder.
				await press(browser, BACKSPACE);
				await is(page, CHIPS, "page:Change folder|own:This device");
				await browser.type("[data-command-menu] input", "pi");
				await browser.wait(`(${ROWS}).split("|").includes("~/code/pi")`);
				await browser.screenshot(join(SHOTS, `location-${name}-3-search.png`));
				await press(browser, BACKSPACE);
				await press(browser, BACKSPACE);
				await is(page, QUERY, "");
				await is(page, CHIPS, "page:Change folder|own:This device");
				await browser.type("[data-command-menu] input", "~/co");
				// No ~/co: the folder its start names first, the path's Create after it.
				await is(page, ROWS, "~/code|Create ~/co");
				await is(page, HIGHLIGHTED, "~/code");
				await press(browser, DOWN);
				await is(page, HIGHLIGHTED, "Create ~/co");
				await press(browser, UP);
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
				await is(page, PILL_TEXT, "~/code");
				await describedAs(page, join(home, "code"));
				if (!viewport.phone) await tipShows(page, join(home, "code"));
				await browser.screenshot(join(SHOTS, `location-${name}-5-picked.png`));
				// Browse… lists the subfolders of the folder shown; Backspace then takes the chips away, one by one.
				await browser.click(PILL);
				await browser.wait(OPEN);
				await is(page, CHIPS, "page:Change location|own:This device|own:code");
				await browser.settled('[data-command-row="Browse…"]');
				await browser.click('[data-command-row="Browse…"]');
				await is(page, QUERY, "~/code/");
				await is(page, ROWS, "Use ~/code/|~/code/pi|~/code/webshop");
				for (let at = 0; at < "~/code/".length; at++) await press(browser, BACKSPACE);
				await is(page, QUERY, "");
				await press(browser, BACKSPACE);
				await is(page, CHIPS, "page:Change location|own:This device");
				await press(browser, BACKSPACE);
				await is(page, CHIPS, "page:Change location");
				await is(page, ROWS, "~/notes|This device");
				await press(browser, BACKSPACE);
				await is(page, CHIPS, "");
				await browser.wait(OPEN);
				await browser.escape();
				await browser.wait(CLOSED);
				assert.equal((await browser.history()).index, before.index, "Escape closed the menu whole");
				await browser.click(PILL);
				await browser.wait(OPEN);
				await is(page, CHIPS, "page:Change location|own:This device|own:code");
				await browser.settled('[data-command-row="webshop"]');
				await browser.click('[data-command-row="webshop"]');
				await browser.wait(CLOSED);
				await is(page, PILL_TEXT, "~/code/webshop");
				await describedAs(page, join(home, "code", "webshop"));
				if (!viewport.phone) await tipShows(page, join(home, "code", "webshop"));
				// A new scratch folder again: the first row on the machine.
				await browser.click(PILL);
				await browser.wait(OPEN);
				await browser.settled('[data-command-row="Scratch folder"]');
				assert.match(await textOf(page, '[data-command-row="Scratch folder"]'), /New per session/);
				await browser.click('[data-command-row="Scratch folder"]');
				await browser.wait(CLOSED);
				await is(page, PILL_TEXT, "a scratch folder");
				await describedAs(page, "A new empty folder, made for each session");
				// The project's own folder again, from its group: no pill, "Change folder" back.
				await browser.click(PILL);
				await browser.wait(OPEN);
				await browser.settled('[data-command-row="~/notes"]');
				await browser.click('[data-command-row="~/notes"]');
				await browser.wait(CLOSED);
				await textOf(page, CHANGE);
				assert.equal(await browser.evaluate<boolean>(`${PILL_TEXT} === undefined`), true, "no pill");
			});
		});
	}

	it("keeps search results in place but inert until the next search answers (desktop)", async () => {
		await picking(DESKTOP, "light", async (page) => {
			const { browser } = page;
			const folders = Array.from({ length: 8 }, (_, i) => `quartz-${i + 1}`);
			for (const folder of folders) await mkdir(join(page.server.home, "notes", folder));
			await browser.click(CHANGE);
			await browser.wait(OPEN);
			await is(page, CHIPS, "page:Change folder|own:This device|own:notes");
			await browser.type("[data-command-menu] input", "q");
			const rows = folders.join("|");
			await is(page, ROWS, rows);
			await is(page, HIGHLIGHTED, "quartz-1");
			await browser.settled("[data-command-menu]");
			const { height } = await browser.box("[data-command-menu]");
			const disabled = `document.querySelectorAll("[data-command-menu] [data-command-row][data-disabled]").length`;
			await gateFrames(page, '"qu"');
			try {
				await browser.call("Input.insertText", { text: "u" });
				await gatedFrames(page);
				assert.equal(await browser.evaluate(ROWS), rows, "the last search stays visible");
				assert.equal(await browser.evaluate(disabled), folders.length);
				assert.equal((await browser.box("[data-command-menu]")).height, height);
				await browser.enter();
				await press(browser, TAB);
				assert.equal(await browser.evaluate(QUERY), "qu", "Tab cannot enter a stale folder");
				const release = await pressRow(browser, "quartz-1");
				await release();
				assert.equal(await browser.evaluate(QUERY), "qu", "no pick or continuation");
			} finally {
				await releaseFrames(page);
			}
			await browser.wait(`(${ROWS}) === ${JSON.stringify(rows)} && ${disabled} === 0`);
			assert.equal((await browser.box("[data-command-menu]")).height, height);
			await browser.type("[data-command-menu] input", "artz-8");
			await is(page, ROWS, "quartz-8");
			await browser.click('[data-command-row="quartz-8"]');
			await is(page, PILL_TEXT, "~/notes/quartz-8");
		});
	});

	it("does not transfer a pending press or arrow selection to the next path's Create", async () => {
		await picking(DESKTOP, "light", async (page) => {
			const { browser } = page;
			for (const folder of ["quartz", "qux"]) await mkdir(join(page.server.home, "notes", folder));
			await browser.click(CHANGE);
			await browser.wait(OPEN);
			await is(page, CHIPS, "page:Change folder|own:This device|own:notes");
			await browser.type("[data-command-menu] input", "~/notes/q");
			await is(page, ROWS, "~/notes/quartz|~/notes/qux|Create ~/notes/q");
			await browser.settled("[data-command-menu]");

			// Same position, different path. A press on Create q must not become a click on Create qu.
			await gateFrames(page, '"qu"');
			await browser.call("Input.insertText", { text: "u" });
			await gatedFrames(page);
			const release = await pressRow(browser, "Create ~/notes/q");
			await releaseFrames(page);
			await is(page, ROWS, "~/notes/quartz|~/notes/qux|Create ~/notes/qu");
			await release();
			await browser.settled("[data-command-menu]");
			assert.equal(await browser.evaluate(QUERY), "~/notes/qu");
			assert.equal(await browser.evaluate(OPEN), true, "the press keeps focus in the field");

			// The second folder disappears: its position now belongs to Create.
			await gateFrames(page, '"qua"');
			await browser.call("Input.insertText", { text: "a" });
			await gatedFrames(page);
			const second = await browser.box('[data-command-row="~/notes/qux"]');
			await browser.call("Input.dispatchMouseEvent", {
				type: "mouseMoved",
				x: second.x + second.width / 2,
				y: second.y + second.height / 2,
			});
			assert.equal(await browser.evaluate(HIGHLIGHTED), "~/notes/quartz", "hover cannot move onto a stale row");
			await press(browser, DOWN);
			await releaseFrames(page);
			await is(page, ROWS, "~/notes/quartz|Create ~/notes/qua");
			assert.equal(await browser.evaluate(HIGHLIGHTED), "~/notes/quartz");
			await browser.enter();
			await is(page, PILL_TEXT, "~/notes/quartz");
		});
	});

	it("closes on the phone's Back, the address kept (phone)", async () => {
		await picking(PHONE, "light", async (page) => {
			const { browser } = page;
			await textOf(page, CHANGE);
			const address = await browser.evaluate<string>("location.pathname + location.search");
			await browser.click(CHANGE);
			await browser.wait(OPEN);
			await browser.back();
			await browser.wait(CLOSED);
			assert.equal(await browser.evaluate<string>("location.pathname + location.search"), address);
		});
	});
});
