// The start screen's Where (`place-picker.tsx`) in a browser, at both widths: its trigger opens the command menu on the
// place page (Global named "No project", the projects, New project…), a pick naming the place, Where's × putting no
// project back; with no project the trigger says "without a project" while the session gets a scratch folder. At a
// project its chip in the menu's field, taken away, goes on to the location page ("No project" its chip), as the No
// project row does: a folder picked shows in the trigger as the folder's words, the × puts the scratch folder back; the
// scratch folder picked there is no project as the screen starts. Its list, search and pick: `place-picker.component.test.tsx`.
// Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, type Browser, DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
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

		it(`takes the project's chip away for a folder with no project, the × putting the scratch folder back (${form})`, async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				await w.page.open(w.at([w.pi]));
				await browser.wait(`${scratchAt(w.pi)}?.textContent === "without a project"`);
				await pickProject(browser, "p3");
				await browser.wait(`${q(`[data-coding-where="${w.p3}"]`)}?.textContent === "p3"`);
				await browser.click("[data-coding-where]");
				// The project is the field's own chip; taking it away is no project: the location page at once.
				await browser.wait(`${q(OWN_CHIP)}?.textContent === "p3"`);
				await browser.settled(OWN_CHIP);
				await browser.click(OWN_CHIP);
				const home = commandRow("Home");
				await browser.wait(`${q(home)}?.textContent.startsWith("Home/") === true`);
				assert.equal(
					await browser.evaluate<string>(`${q(OWN_CHIP)}.textContent`),
					"No project",
					"the chip says so",
				);
				await browser.settled(home);
				await browser.click(home);
				await menuClosed(browser);
				// No project: the folder is Where's words, and the × shows.
				await browser.wait(`${wordsAt(w.pi)}?.textContent === "~" && ${q(RESET)} !== null`);
				await browser.click(RESET);
				await browser.wait(`${scratchAt(w.pi)}?.textContent === "without a project" && ${q(RESET)} === null`);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});

		it(`goes on from No project to the location page, its scratch folder first (${form})`, async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				await w.page.open(w.at([w.pi]));
				await browser.wait(`${scratchAt(w.pi)}?.textContent === "without a project"`);
				await pickProject(browser, "p3");
				await browser.wait(`${q(`[data-coding-where="${w.p3}"]`)}?.textContent === "p3"`);
				await browser.click("[data-coding-where]");
				await browser.settled(commandRow("No project"));
				await browser.click(commandRow("No project"));
				await browser.settled(commandRow("Scratch folder"));
				// Once Home answers, the p3 folder chip wraps onto a new line on phones and moves the row.
				await browser.wait(
					`Array.from(document.querySelectorAll('${OWN_CHIP}')).some(chip => chip.textContent === "p3")`,
				);
				await browser.click(commandRow("Scratch folder"));
				await menuClosed(browser);
				// No project in a scratch folder: where the screen starts over, so no ×.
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

/** The command menu field's own chip: the place page's project, or its "No project". */
const OWN_CHIP = '[data-command-menu] [data-command-chip="own"]';

/** Opens Where's place page and picks `title`. */
async function pickProject(browser: Browser, title: string): Promise<void> {
	await browser.click("[data-coding-where]");
	await browser.settled(commandRow(title));
	await browser.click(commandRow(title));
	await menuClosed(browser);
}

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
