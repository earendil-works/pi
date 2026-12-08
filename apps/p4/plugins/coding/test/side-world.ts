// The side pane's page tests' world and tools (`side-pane.test.ts` on a desktop, `side-sheet.test.ts` on a phone): the
// coding world with `test/plugins/coding-side`'s entries, its page recording history; an entry the owner's single-file
// plugin adds and removes; the addresses, the history moves and the pane's waits; the divider's width, its storage
// writes and touches; the drawer's name and its panel's tab.

import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context, type WorkspaceId } from "@earendil-works/p4/v1";
import type { OpenedPage, Viewport } from "@earendil-works/p4/v1/testing";
import { type HistoryMove, historyMoves, pathTo, recordHistory } from "../../things/test/test-app-page.ts";
import { SIDE_WIDTH_KEY } from "../side-width.ts";
import { type CodingWorld, codingWorld } from "./world.ts";

/** The side entries and the card that opens one. */
export const SIDE = "test/plugins/coding-side";
/** Writes a finished tool call into a session's conversation. */
export const ANSWER = "test/plugins/transcript-answer";
/** The entries' parts. */
export const NOTES = "p4-test-coding-side.notes";
export const OTHER = "p4-test-coding-side.other";
export const GONE = "gone-side.pane";

/** A side entry, as the owner's single-file plugin a case writes and removes (titled with a built-in's text). */
export const GONE_PLUGIN = `import { defineFacet } from "@earendil-works/p4/v1";
import { DescriptionIcon, plugin, SessionParts, sidePart } from "@earendil-works/p4/v1/web";
const GONE = plugin("gone-side").sidePart<undefined>("pane");
export default defineFacet((_host, self) => {
	self.contribute(SessionParts, [
		sidePart({
			token: GONE,
			title: { namespace: "p4.transcript", key: "sessionView", params: [] },
			Icon: DescriptionIcon,
			component: () => <div data-side-entry="gone" />,
		}),
	]);
});
`;

/** The built-ins left out: the Files pane's side entry would be one more than the cases' own. */
export const NO_FILES = ["files"];

/** The address of `path` in the coding app with its piece `piece` (none: no piece). */
export function address(
	path: readonly WorkspaceId[],
	piece: readonly string[] = [],
	choice = "?app=p4.coding.app",
): string {
	return pathTo(path, `${piece.length === 0 ? "" : `/-/${piece.join("/")}`}${choice}`);
}

/** Asserts the page's history calls since `since` are `calls`; answers how many there are so far. */
export async function moved(
	page: OpenedPage,
	since: number,
	calls: readonly HistoryMove[],
	flow: string,
): Promise<number> {
	const moves = await historyMoves(page);
	assert.deepEqual(moves.slice(since), calls, flow);
	return moves.length;
}

/** Whether the first element `selector` matches is visible (not merely in the DOM). */
export function visible(page: OpenedPage, selector: string): Promise<boolean> {
	return page.browser.evaluate(
		`document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`,
	);
}

/**
 * Waits until the side pane, or its sheet, is drawn for good (a sheet slides in, its bar lays out its tabs), so a click
 * lands on what it aims at.
 */
export function settledPane(page: OpenedPage): Promise<void> {
	return page.browser.settled("[data-coding-side], [data-coding-side-sheet]");
}

/** Waits until `selector` matches nothing. */
export function gone(page: OpenedPage, selector: string): Promise<void> {
	return page.browser.wait(`document.querySelector(${JSON.stringify(selector)}) === null`);
}

/** The coding world at `viewport` with the side entries, its page recording history, open at Deploy fix's `piece`. */
export async function sideWorld(
	viewport: Viewport,
	piece: readonly string[] = [],
	options: { readonly plugins?: readonly string[]; readonly scheme?: "light" | "dark" } = {},
): Promise<{ readonly w: CodingWorld; readonly deployFix: readonly WorkspaceId[] }> {
	const w = await codingWorld(
		viewport,
		options.scheme ?? "light",
		"owner",
		[SIDE, ...(options.plugins ?? [])],
		NO_FILES,
	);
	const deployFix = [w.pi, w.p3, w.deployFix];
	await opened(w, async () => {
		await recordHistory(w.page);
		await w.page.open(address(deployFix, piece));
		await w.page.browser.wait(`document.querySelector("[data-coding-side-toggle='${NOTES}']") !== null`);
	});
	return { w, deployFix };
}

/**
 * The coding world at `viewport` whose one side entry is the owner's single-file plugin (`GONE_PLUGIN`, at `file`),
 * its page recording history, open at Deploy fix.
 */
export async function goneWorld(
	viewport: Viewport,
): Promise<{ readonly w: CodingWorld; readonly deployFix: readonly WorkspaceId[]; readonly file: string }> {
	const w = await codingWorld(viewport, "light", "owner", [], NO_FILES);
	const deployFix = [w.pi, w.p3, w.deployFix];
	const file = join(w.page.server.userRoot, "gone-side.web.tsx");
	await opened(w, async () => {
		await mkdir(w.page.server.userRoot, { recursive: true });
		await writeFile(file, GONE_PLUGIN);
		await w.page.server.apply(context);
		await recordHistory(w.page);
		await w.page.open(address(deployFix));
		await w.page.browser.wait(`document.querySelector("[data-coding-side-toggle='${GONE}']") !== null`);
	});
	return { w, deployFix, file };
}

/** Runs a world's `setup`; a failure closes the world's browser and server before it is rethrown. */
async function opened(w: CodingWorld, setup: () => Promise<void>): Promise<void> {
	try {
		await setup();
	} catch (error) {
		await w.close();
		throw error;
	}
}

/** Ends a case: nothing failed on the page or the server. */
export function noErrors(w: CodingWorld): void {
	assert.deepEqual(w.page.browser.errors, []);
	assert.deepEqual(w.page.server.errors, []);
}

/** The divider's value: the pane's width in percent. */
export const WIDTH = `document.querySelector("[data-coding-side-divider]")?.getAttribute("aria-valuenow")`;

/**
 * A script for before the page loads: every write of the side pane's width is listed in `window.widthWrites`;
 * `refuse`: the storage then refuses it, as a full or private one does.
 */
export function countWrites(refuse: boolean): string {
	return `(() => {
	window.widthWrites = [];
	const real = Storage.prototype.setItem;
	Storage.prototype.setItem = function (key, value) {
		if (key !== ${JSON.stringify(SIDE_WIDTH_KEY)}) return real.call(this, key, value);
		window.widthWrites.push(value);
		if (${refuse}) throw new DOMException("full", "QuotaExceededError");
		return real.call(this, key, value);
	};
})()`;
}

/** Sends a touch event with the contacts `points` (CDP: one event per contact that changed). */
export async function touch(
	page: OpenedPage,
	type: "touchStart" | "touchMove" | "touchEnd",
	points: readonly { readonly x: number; readonly y: number; readonly id: number }[],
): Promise<void> {
	await page.browser.call("Input.dispatchTouchEvent", { type, touchPoints: points });
}

/** An expression: the accessible name of the element `selector` matches, from its labelling elements or its label. */
export function nameOf(selector: string): string {
	return `(() => { const e = document.querySelector(${JSON.stringify(selector)});
	const ids = e.getAttribute("aria-labelledby");
	const by = ids === null ? [] : ids.split(" ").map((id) => document.getElementById(id)).filter((l) => l !== null);
	return by.length > 0 ? by.map((l) => l.textContent).join(" ") : e.getAttribute("aria-label"); })()`;
}

/** An expression: the shown panel is tab `part`'s, each naming the other, and holds the shown entry. */
export function tiedPanel(part: string): string {
	return `(() => { const tab = document.querySelector("[data-coding-side-tab='${part}']");
	const panel = document.querySelector("[data-coding-side-panel]");
	return panel.getAttribute("role") === "tabpanel" && panel.dataset.codingSidePanel === "${part}"
		&& tab.getAttribute("aria-controls") === panel.id && panel.getAttribute("aria-labelledby") === tab.id
		&& panel.querySelector("[data-side-entry]") !== null; })()`;
}

/** Waits until `check` holds (what the page logs reaches the test as it comes), for at most five seconds. */
export async function eventually(check: () => boolean): Promise<void> {
	for (let tries = 0; tries < 200 && !check(); tries += 1) await new Promise((done) => setTimeout(done, 25));
	assert.ok(check(), "the condition held in time");
}

/** Presses `key` in the focused element. */
export async function press(page: OpenedPage, key: "ArrowLeft" | "ArrowRight"): Promise<void> {
	const code = key === "ArrowLeft" ? 37 : 39;
	for (const type of ["keyDown", "keyUp"])
		await page.browser.call("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: code });
}
