// Closing the side panel the menu opened, in a browser on a desktop (`pane-commands.tsx`'s Close side panel, the files'
// Browse files, the layout's `mod+; w`, each handled in the session frame's command scope or its pane's): in a coding session, the menu's Browse files opens the Files pane with the
// focus (its view in the address, a step, the DOM's focus in its body); the menu's Close side panel closes it, asked
// there and asked from the transcript, and so does `mod+; w` right after Browse files. Each close leaves the pane's entry for
// the session's, the one before Browse files, and the pane stays gone (the address's old focus, still there while the
// menu's entry is left, puts nothing back). Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, type OpenedPage } from "@earendil-works/pi-roam/v1/testing";
import { areaWorld, gone, moved, noErrors, settledArea, sidePane } from "../../../test/coding-area.ts";
import { type HistoryMove, historyMoves } from "../../../test/page-tools.ts";

/** The Files pane's id in the area. */
const FILES = sidePane("pi.files.pane");

/** Presses `key` (its DevTools description) with `modifiers` (Alt 1, Ctrl 2, Meta 4, Shift 8). */
async function press(
	page: OpenedPage,
	key: { readonly key: string; readonly code: string; readonly keyCode: number },
	modifiers = 0,
): Promise<void> {
	const event = { key: key.key, code: key.code, windowsVirtualKeyCode: key.keyCode, modifiers };
	await page.browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...event });
	await page.browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...event });
}

const KEY_K = { key: "k", code: "KeyK", keyCode: 75 };
const SEMICOLON = { key: ";", code: "Semicolon", keyCode: 186 };
const KEY_W = { key: "w", code: "KeyW", keyCode: 87 };

/** `mod` as the page reads it: Meta on a Mac (where headless Chromium may say it runs), Ctrl elsewhere. */
async function modOf(page: OpenedPage): Promise<number> {
	return (await page.browser.evaluate<boolean>("/Mac|iPhone|iPad/.test(navigator.platform)")) ? 4 : 2;
}

/** Opens the menu with its key and picks the command titled `title`. */
async function run(page: OpenedPage, mod: number, title: string): Promise<void> {
	await press(page, KEY_K, mod);
	const row = `[data-command-menu] [data-command-row=${JSON.stringify(title)}]`;
	await page.browser.wait(`document.querySelector(${JSON.stringify(row)}) !== null`);
	await page.browser.click(row);
	await page.browser.wait(`document.querySelector("[data-command-menu]") === null`);
}

/** Waits until the Files pane is gone and the page is back at the session's own entry, number `entry`. */
async function closedAt(page: OpenedPage, entry: number): Promise<void> {
	await gone(page, `[data-pane-tab='${FILES}']`);
	await page.browser.wait(`!location.pathname.includes("~side") && navigation.currentEntry.index === ${entry}`);
	// Still gone once the history settled: the address's old focus put nothing back.
	await settledArea(page);
	assert.equal(await page.browser.evaluate(`document.querySelector("[data-pane-tab='${FILES}']") === null`), true);
}

/** Whether the Files pane is open (its tab), focused (the address) and holds the DOM's focus. */
const filesShown = `document.querySelector("[data-pane-tab='${FILES}']") !== null && location.pathname.includes("~side/pi.files.pane") && document.activeElement?.closest("[data-pane-body]")?.dataset.pane === "${FILES}"`;

describe("closing the Files pane Browse files opened", { skip: BROWSER_SKIP }, () => {
	it("closes it by Close side panel, and by mod+; w right after Browse files", async () => {
		const { w } = await areaWorld(DESKTOP);
		try {
			const { page } = w;
			const mod = await modOf(page);
			await settledArea(page);
			// The person's focus in the transcript first, as after reading it.
			await page.browser.click("[data-coding-area] [data-pane-body][data-pane='transcript']");
			const entry = await page.browser.evaluate<number>("navigation.currentEntry.index");
			let moves = (await historyMoves(page)).length;
			const browse = async (flow: string) => {
				// The menu's entry pushed and left, then the pane's step.
				await run(page, mod, "Browse files");
				await page.browser.wait(filesShown);
				moves = await moved(page, moves, ["pushState", "traverseTo", "pushState"], flow);
			};
			// The pane's entry replaced with the session's address and so left for the entry below it: Back from there
			// goes where it went before Browse files.
			const LEFT: readonly HistoryMove[] = ["replaceState", "traverseTo"];
			await browse("Browse files");
			// Close side panel with the pane focused (the owner's path): the menu's entry pushed and left, then the pane's.
			await run(page, mod, "Close side panel");
			await closedAt(page, entry);
			moves = await moved(page, moves, ["pushState", "traverseTo", ...LEFT], "Close side panel");
			// Close side panel from the transcript's focus: the latest view beside it, the Files pane. A press focuses in
			// place, so the pane's entry is left as by a close.
			await browse("Browse files again");
			await page.browser.click("[data-coding-area] [data-pane-body][data-pane='transcript']");
			await page.browser.wait(`!location.pathname.includes("~side") && navigation.currentEntry.index === ${entry}`);
			moves = await moved(page, moves, LEFT, "the press in the transcript");
			await run(page, mod, "Close side panel");
			await closedAt(page, entry);
			moves = await moved(page, moves, ["pushState", "traverseTo"], "Close side panel from the transcript");
			// `mod+; w` right after Browse files: the focused pane, the Files pane.
			await browse("Browse files a third time");
			await press(page, SEMICOLON, mod);
			await press(page, KEY_W);
			await closedAt(page, entry);
			await moved(page, moves, LEFT, "mod+; w");
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});
