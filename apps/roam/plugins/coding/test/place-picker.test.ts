// The start screen's Where (`place-picker.tsx`) in a browser, at both widths: its trigger opens the command menu on the
// place page (Global named "No project", the projects, New project…), a pick naming the place, Where's × putting no
// project back; with no project the trigger says "without a project" while the session gets a scratch folder, and the
// page ends with Choose a folder…, going on to the location page: a pick shows in the trigger as the folder's words,
// the × puts the scratch folder back. Its list, search and pick on page stand-ins: `place-picker.stand-ins.test.tsx`.
// Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { codingWorld } from "../../../test/coding-world.ts";
import { commandRow, menuClosed } from "../../../test/page-tools.ts";

describe("the start screen's Where", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";

		it(`picks a project on the command menu's place page, the × back to no project (${form})`, async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				await w.page.open(w.at([w.pi]));
				await browser.wait(`${scratchAt(w.pi)}?.textContent === "without a project"`);
				const before = await browser.history();
				await browser.click("[data-coding-where]");
				await browser.wait(`${q(commandRow("No project"))} !== null && ${q(commandRow("p3"))} !== null`);
				await browser.settled(commandRow("p3"));
				await browser.click(commandRow("p3"));
				await menuClosed(browser);
				await browser.wait(`${q(`[data-coding-where="${w.p3}"]`)}?.textContent === "p3"`);
				// p3 in its own folder: none named, "Change folder" beside it.
				await browser.wait(`${q("[data-coding-start-places] [data-coding-start-change-folder]")} !== null`);
				await browser.click(RESET);
				await browser.wait(`${scratchAt(w.pi)}?.textContent === "without a project" && ${q(RESET)} === null`);
				const after = await browser.history();
				assert.equal(after.urls[after.index], before.urls[before.index], "the start screen's address");
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});

		it(`picks a folder with no project through Choose a folder…, the × putting the scratch folder back (${form})`, async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				await w.page.open(w.at([w.pi]));
				await browser.wait(`${scratchAt(w.pi)}?.textContent === "without a project"`);
				assert.equal(await browser.evaluate<boolean>(`${q(RESET)} === null`), true, "no × at the start");
				await browser.click("[data-coding-where]");
				await browser.settled(commandRow("Choose a folder…"));
				await browser.click(commandRow("Choose a folder…"));
				const home = commandRow("Home");
				await browser.wait(`${q(home)}?.textContent.startsWith("Home/") === true`);
				await browser.settled(home);
				await browser.click(home);
				await menuClosed(browser);
				// Still no project: the folder is Where's words, and the × shows.
				await browser.wait(`${wordsAt(w.pi)}?.textContent === "~" && ${q(RESET)} !== null`);
				await browser.click(RESET);
				await browser.wait(`${scratchAt(w.pi)}?.textContent === "without a project" && ${q(RESET)} === null`);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});

/** The sentence's ×. */
const RESET = "[data-coding-start-reset]";

/** `selector`'s element, in the page. */
function q(selector: string): string {
	return `document.querySelector(${JSON.stringify(selector)})`;
}

/** Where's "without a project" at `place` (a scratch folder), in the page. */
function scratchAt(place: string): string {
	return q(`[data-coding-where="${place}"] [data-coding-start-scratch]`);
}

/** The location's words in Where's trigger at `place` (no project, a folder), in the page. */
function wordsAt(place: string): string {
	return q(`[data-coding-where="${place}"] [data-sessions-location-words]`);
}
