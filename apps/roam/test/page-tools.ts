// Pi Roam's own page tests' tools (built-in plugins' tests and the base's; not public): the frame recorder and its gate
// (`/v1/testing`'s `pageWorld` records with it too), every value an attribute takes, the history calls a page makes, a
// target's address and the wait for it, Pi's Settings face (a page that passes through) and the person's own modal
// route over a page, a click on what is drawn for good, a pick from a session area's "+" menu, the looks a page can be
// drawn in, a component's browser runs on the things probe (`onPages`), and picks in the folder picker's location page
// (its machine's home, a folder under Browse…); an edit of a plugin copy's component applied, its element marked so
// that only the new code draws the mark (`applyMarked`).

import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT, until } from "@earendil-works/pi-roam/v1";
import {
	type Browser,
	DESKTOP,
	ids,
	type OpenedPage,
	type PageWorld,
	type PageWorldAs,
	PHONE,
	pageWorld,
	SHOTS,
	thingsStore,
	type Viewport,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { Paged } from "../src/api/v1/testing/frames.ts";
import { HELD_LINGER_CAP } from "../src/api/v1/web/held-store.ts";

export {
	gatedFrames,
	gateFrames,
	heldFrames,
	type Paged,
	recordFrames,
	releaseFrames,
	type SentFrame,
	type SentHold,
	sentFrames,
	sentHolds,
} from "../src/api/v1/testing/frames.ts";

/** Resolves once the page has painted its next frame. */
export const PAINTED = "new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))";

/** The things layer's components probe (`test/plugins/things-probe`): a page root drawing one component by `probe`. */
export const THINGS_PROBE = "test/plugins/things-probe";

/** How a page is drawn: its viewport and the system's colour scheme. */
export type Look = { readonly viewport: Viewport; readonly colorScheme: "light" | "dark" };

/** The desktop's width, light: the look of a run whose assertions need no other. */
export const DESKTOP_LIGHT: Look = { viewport: DESKTOP, colorScheme: "light" };

/** The looks a page can be drawn in: the desktop's and the phone's widths, each light and dark. */
export const LOOKS: readonly Look[] = [
	DESKTOP_LIGHT,
	{ viewport: DESKTOP, colorScheme: "dark" },
	{ viewport: PHONE, colorScheme: "light" },
	{ viewport: PHONE, colorScheme: "dark" },
];

/** A component's browser case's checks on its page world, for its reader `role`. */
export type PageCheck = (w: PageWorld, role: PageWorldAs) => Promise<void>;

/** One run of a component's browser case: who the page is for, and its look. */
export type PageRun = { readonly as: PageWorldAs; readonly look: Look };

/**
 * One run per page person: the owner, an Editor of Team, a guest of Team (a Viewer), on the desktop in light: for a
 * case whose assertions differ by who reads.
 */
export const EVERY_ROLE: readonly PageRun[] = (["owner", "editor", "guest"] as const).map((as) => ({
	as,
	look: DESKTOP_LIGHT,
}));

/**
 * A component's browser case (testing.md, "UI tests"): `check` on a page world of its own on the things probe, one
 * `it` per run of `runs` (those whose assertions differ: who reads, or the width a step needs); every run ends with a
 * screenshot (`SHOTS`), the page left (`browser.leave()`, so what its mounted components read and never used is
 * reported), and with nothing logged as an error by the page or reported by the server.
 */
export function onPages(component: string, runs: readonly PageRun[], check: PageCheck): void {
	for (const run of runs)
		it(`${component} as the ${run.as} (${lookName(run.look)})`, () => onPage(component, run, check));
}

/** One run of `onPages` (see there): rejects with its failure. */
export async function onPage(component: string, { as: role, look }: PageRun, check: PageCheck): Promise<void> {
	const { viewport, colorScheme } = look;
	const w = await pageWorld({ plugins: [THINGS_PROBE], as: role, viewport, colorScheme });
	try {
		await check(w, role);
		await w.page.browser.screenshot(join(SHOTS, `${component}-${role}-${lookName(look).replace(", ", "-")}.png`));
		await w.page.browser.leave();
		assert.deepEqual(w.page.browser.errors, []);
		assert.deepEqual(w.page.server.errors, []);
	} finally {
		await w.close();
	}
}

/** A look in words: its width's name and its scheme ("desktop, light"). */
function lookName({ viewport, colorScheme }: Look): string {
	return `${viewport.phone ? "phone" : "desktop"}, ${colorScheme}`;
}

/**
 * Records every value attribute `name` takes on the page's elements from its next document on (`attributeValues` reads
 * them), however briefly: on an element inserted with it (or inside what was inserted, or removed), and each value it
 * is set to, so a form a component renders and replaces before the browser paints is seen too. Call before the probe.
 */
export async function recordAttribute(page: OpenedPage, name: string): Promise<void> {
	await page.browser.call("Page.addScriptToEvaluateOnNewDocument", { source: recordAttributeScript(name) });
}

/**
 * The values attribute `name` took since `recordAttribute`'s document: each distinct value once, in no defined order
 * (an inserted subtree is read as it is when its records are read, so values set in one task can come in another
 * order).
 */
export function attributeValues(page: OpenedPage, name: string): Promise<readonly string[]> {
	return page.browser.evaluate(`window.attributeValues?.[${JSON.stringify(name)}] ?? []`);
}

/**
 * What the page runs before its own scripts for `recordAttribute`: a `MutationObserver` on the whole document from its
 * start. A node inserted and removed again before its records are read is in both lists, its subtree whole, and an
 * attribute's earlier value is its record's `oldValue`, so nothing the page rendered between two records is missed.
 */
function recordAttributeScript(name: string): string {
	return `(() => {
	const name = ${JSON.stringify(name)};
	const seen = ((window.attributeValues ??= {})[name] = []);
	const note = (value) => {
		if (value !== null && !seen.includes(value)) seen.push(value);
	};
	const within = (node) => {
		if (node.nodeType !== Node.ELEMENT_NODE) return;
		note(node.getAttribute(name));
		for (const element of node.querySelectorAll("[" + name + "]")) note(element.getAttribute(name));
	};
	new MutationObserver((records) => {
		for (const record of records)
			if (record.type === "attributes") {
				note(record.oldValue);
				note(record.target.getAttribute(name));
			} else for (const node of [...record.addedNodes, ...record.removedNodes]) within(node);
	}).observe(document, {
		subtree: true,
		childList: true,
		attributes: true,
		attributeFilter: [name],
		attributeOldValue: true,
	});
})();`;
}

/** A history call the page made. */
export type HistoryMove = "pushState" | "replaceState" | "go" | "traverseTo";

/** What the page runs before its own scripts: each history call (the Navigation API's traversals too), in order. */
const RECORD_HISTORY = `window.historyMoves = []; (() => {
	const record = (target, call) => {
		const real = target[call].bind(target);
		target[call] = (...args) => { window.historyMoves.push(call); return real(...args); };
	};
	for (const call of ["pushState", "replaceState", "go"]) record(history, call);
	record(navigation, "traverseTo");
})();`;

/** Records every history call from the page's next document on (`historyMoves` reads them). */
export async function recordHistory(page: OpenedPage): Promise<void> {
	await page.browser.call("Page.addScriptToEvaluateOnNewDocument", { source: RECORD_HISTORY });
}

/** The history moves the page made since `recordHistory`'s document, in order. */
export function historyMoves(page: OpenedPage): Promise<readonly HistoryMove[]> {
	return page.browser.evaluate("window.historyMoves ?? []");
}

/**
 * A target's address at the workspace path `idList` (every id from Pi down), with `rest` after it (`/t/x`, `?app=a`).
 */
export function pathTo(idList: readonly string[], rest = ""): string {
	return `/w/${idList.join("/")}${rest}`;
}

/**
 * Pi's Settings face (`/w/<pi>/settings`) on `page`'s server: a page drawn in the main area by no app, its address
 * never corrected, so a test passing through a page (or wanting one of the chrome's with no app) moves exactly once.
 */
export async function piSettings(page: OpenedPage): Promise<string> {
	const { pi } = await thingsStore(page.server.host, BACKGROUND_CONTEXT);
	return pathTo([pi], "/settings");
}

/** The address of the person's own modal route (`pi.chrome.me`) at `section` (none: its start) over the page `page`. */
export function meOver(page: string, section?: string): string {
	const piece = section === undefined ? "" : `/${section}`;
	return `${page}${page.includes("?") ? "&" : "?"}modal=pi.chrome.me${piece}`;
}

/** Waits until the page's address is `path`. */
export async function at(page: OpenedPage, path: string): Promise<void> {
	await page.browser.wait(`location.pathname + location.search === ${JSON.stringify(path)}`);
}

/**
 * Clicks `selector` once it is drawn for good (testing.md rule 2): its box the same over three polls, so a row drawn
 * late above it (a list's late rows, a label's final words) can't move it between the aim and the click.
 */
export async function press(w: { readonly page: Paged }, selector: string): Promise<void> {
	const at = JSON.stringify(selector);
	// A wait like every other (the case timeout bounds it): true once the box read the same three polls running.
	await w.page.browser.wait(`(() => {
		const r = document.querySelector(${at})?.getBoundingClientRect();
		if (r === undefined) return false;
		const now = r.x + "," + r.y;
		const last = window.__pressed;
		window.__pressed = { now, same: last?.now === now ? last.same + 1 : 0 };
		return window.__pressed.same >= 3;
	})()`);
	await w.page.browser.evaluate("delete window.__pressed");
	await w.page.browser.click(selector);
}

/**
 * Picks side entry `part` from a "+" menu of a session's area in the coding app: the "+" `add` finds (by default the
 * first: a desktop's first group's, a phone's strip chip), then its item, each pressed once drawn for good.
 */
export async function addView(page: Paged, part: string, add = "[data-coding-add]"): Promise<void> {
	await press({ page }, add);
	await press({ page }, `[data-coding-add-menu] [data-coding-add-item='${part}']`);
}

/**
 * Floods `page`'s held references through `test/plugins/held-flood` (loaded with the page): `HELD_LINGER_CAP`
 * workspaces held and given back at once, so the cap lets go of every reference that lingered before them. The page's
 * `data-held-flood` counts the floods done.
 */
export async function floodHeld(page: Paged): Promise<void> {
	await page.browser.evaluate(
		`void window.dispatchEvent(new CustomEvent("held-flood.run", { detail: ${HELD_LINGER_CAP} }))`,
	);
}

/** The open command menu's row titled `title`. */
export function commandRow(title: string): string {
	return `[data-command-menu] [data-command-row=${JSON.stringify(title)}]`;
}

/** Waits until the command menu is closed. */
export function menuClosed(browser: Browser): Promise<void> {
	return browser.wait(`document.querySelector("[data-command-menu]") === null`);
}

/**
 * Opens the folder picker `picker` finds (its location page in the command menu) and picks its machine's home once
 * known (the Home row's hint its full path), the menu closed after.
 */
export async function pickHome(browser: Browser, picker: string): Promise<void> {
	await browser.click(picker);
	const row = commandRow("Home");
	await browser.wait(`document.querySelector(${JSON.stringify(row)})?.textContent.startsWith("Home/") === true`);
	await browser.settled(row);
	await browser.click(row);
	await menuClosed(browser);
}

/**
 * Opens the folder picker `picker` finds, presses Browse… (the current folder's subfolders) and picks the one shown as
 * `folder` (`~/code`), `listed` run between its listing and the press, the menu closed after.
 */
export async function browseTo(
	browser: Browser,
	picker: string,
	folder: string,
	listed?: () => Promise<void>,
): Promise<void> {
	await browser.click(picker);
	await browser.settled(commandRow("Browse…"));
	await browser.click(commandRow("Browse…"));
	await browser.settled(commandRow(folder));
	await listed?.();
	await browser.click(commandRow(folder));
	await menuClosed(browser);
}

/**
 * Edits file `file` of the plugin copy `copy` (its folder `folder`, Chord's name of it too) where `find` declares an
 * element's data (`data={{ ... }}`, once in the file), adding `data-reloaded="1"` to it, and applies the edit on
 * `page`'s server: an element carrying the mark is drawn by the new code only.
 */
export async function applyMarked(
	page: OpenedPage,
	copy: string,
	folder: string,
	file: string,
	find: string,
): Promise<void> {
	const path = join(copy, file);
	const source = await readFile(path, "utf8");
	assert.equal(source.split(find).length, 2, `${file} declares ${find} once`);
	assert.ok(find.endsWith(" }}"), "the find ends the element's data");
	await writeFile(path, source.replace(find, `${find.slice(0, -3)}, "data-reloaded": "1" }}`));
	await until(
		page.server.plugins,
		(marks) => marks.dirty.includes(ids.pluginPath(folder)),
		within("the copy marked changed", BACKGROUND_CONTEXT),
	);
	const applied = await page.server.apply(BACKGROUND_CONTEXT);
	assert.equal(applied.stopped, undefined, "the apply went through");
}
