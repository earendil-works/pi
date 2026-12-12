// The coding tools' cards in the steps view of the coding app's session area, at a phone's width and a desktop's, on
// calls written as Durable writes them (`cards-page.ts`): a failed call's step says what went wrong in the card's words
// ("No such file: server/secrets.json"), a failed command's exit code at the end of its title's line, never cut ("exit
// 127"), and opens to its error without Durable's diagnostics block, nowhere on the page; a read of a picture opens to
// the picture alone, which opens the viewer as a history step (pushState) that Back closes. Shots in `SHOTS`
// (`coding-cards-<case>-<width>`). Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, type OpenedPage, PHONE, SHOTS } from "@earendil-works/p4/v1/testing";
import { areaWorld, moved, noErrors } from "../../../test/coding-area.ts";
import { historyMoves } from "../../../test/page-tools.ts";
import { FAILING, imageRead, openStep, showSteps, step, write } from "./cards-page.ts";

/** The texts of step `index`'s parts: its button (title and description) and its opened sections. */
function stepTexts(page: OpenedPage, index: number): Promise<{ readonly button: string; readonly sections: string[] }> {
	return page.browser.evaluate(`(() => {
		const item = document.querySelector(${JSON.stringify(step(index))});
		return {
			button: item.querySelector("button").textContent,
			sections: [...item.querySelectorAll("section")].map((section) => section.textContent),
		};
	})()`);
}

/** Whether the picture viewer shows. */
const VIEWER_SHOWN = `document.querySelector("[data-transcript-viewer]")?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`;

/** Whether the page shows Durable's diagnostics block anywhere. */
const HARNESS_SHOWN = `document.body.innerText.includes("<harness>") || document.body.innerText.includes("[error]")`;

for (const viewport of [PHONE, DESKTOP]) {
	const width = viewport.phone ? 400 : 1300;
	describe(`the coding tools' cards at ${width} px`, { skip: BROWSER_SKIP }, () => {
		it("a failed step says what went wrong in its words and opens to its error, never Durable's diagnostics block", async () => {
			const { w } = await areaWorld(viewport);
			try {
				const { page } = w;
				await write(w, FAILING, "Three things failed.");
				await showSteps(page, FAILING.length);
				for (let index = 0; index < FAILING.length; index++) await openStep(page, index);
				const [read, edit, bash] = await Promise.all([0, 1, 2].map((index) => stepTexts(page, index)));
				assert.match(read!.button, /Read secrets\.json\s*No such file: server\/secrets\.json/);
				assert.deepEqual(read!.sections, [
					"ErrorENOENT: no such file or directory, open '/home/kim/webshop/server/secrets.json'",
				]);
				assert.match(edit!.button, /Edited package\.json\s*Could not find the exact text in package\.json/);
				assert.ok(
					edit!.sections.at(-1)?.startsWith("ErrorCould not find the exact text"),
					`edit: ${edit!.sections}`,
				);
				assert.match(bash!.button, /^Ran \.\/deploy\.sh --dry-run\/bin\/bash: line 1.*, exit 127$/);
				// The exit code shows whole at the end of the title's line, however long the title.
				const end = await page.browser.evaluate<{ shown: boolean; whole: boolean; inLine: boolean }>(`(() => {
					const end = document.querySelector(${JSON.stringify(`${step(2)} [data-step-failure]`)});
					const title = end.closest("button").querySelector("span span").getBoundingClientRect();
					const box = end.getBoundingClientRect();
					return {
						shown: end.checkVisibility({ visibilityProperty: true, opacityProperty: true }),
						whole: end.parentElement.scrollWidth <= end.parentElement.clientWidth + 1,
						inLine: box.top < title.bottom && box.bottom > title.top && box.left >= title.right - 1,
					};
				})()`);
				assert.deepEqual(
					end,
					{ shown: true, whole: true, inLine: true },
					"the exit code on the title's line, whole",
				);
				assert.ok(bash!.sections.at(-1)?.startsWith("Error/bin/bash: line 1"), `bash: ${bash!.sections}`);
				assert.equal(await page.browser.evaluate(HARNESS_SHOWN), false, "no diagnostics block anywhere");
				const marked = await page.browser.evaluate<number>(
					`document.querySelectorAll('[data-transcript-steps] section[data-step-error]').length`,
				);
				assert.equal(marked, 3, "each error marked as one");
				await page.browser.settled("[data-transcript-steps]");
				await page.browser.screenshot(join(SHOTS, `coding-cards-failed-${width}.png`));
				noErrors(w);
			} finally {
				await w.close();
			}
		});

		it("a read of a picture opens to the picture, which opens the viewer as a history step that Back closes", async () => {
			const { w } = await areaWorld(viewport);
			try {
				const { page } = w;
				await write(w, [imageRead()], "Here is the logo.");
				await showSteps(page, 1);
				await openStep(page, 0);
				const picture = `${step(0)} [data-transcript-image="loaded"]`;
				await page.browser.wait(`document.querySelector(${JSON.stringify(picture)})?.naturalWidth === 192`);
				const read = await stepTexts(page, 0);
				assert.match(read.button, /^Read logo\.pngImage$/);
				assert.deepEqual(read.sections, ["Image"], "the picture alone: no output, no note");
				assert.equal(await page.browser.evaluate(HARNESS_SHOWN), false);
				await page.browser.settled("[data-transcript-steps]");
				await page.browser.screenshot(join(SHOTS, `coding-cards-image-${width}.png`));
				const seen = (await historyMoves(page)).length;
				const index = (await page.browser.history()).index;
				await page.browser.click(`${step(0)} [data-transcript-images] button`);
				await page.browser.wait(VIEWER_SHOWN);
				await page.browser.wait(
					`document.querySelector("[data-transcript-viewer] img[data-image-viewer-picture]")?.naturalWidth === 192`,
				);
				await moved(page, seen, ["pushState"], "the viewer opened: a step");
				// Grown from its thumbnail onto the dark stage: the shot once the flight ended.
				await page.browser.wait(`document.getAnimations().every((animation) => animation.playState !== "running")`);
				await page.browser.screenshot(join(SHOTS, `coding-cards-viewer-${width}.png`));
				await page.browser.back();
				await page.browser.wait(`!(${VIEWER_SHOWN})`);
				assert.equal((await page.browser.history()).index, index, "Back closed the viewer, the page as it was");
				assert.equal(
					await page.browser.evaluate(`document.querySelector(${JSON.stringify(picture)}) !== null`),
					true,
				);
				noErrors(w);
			} finally {
				await w.close();
			}
		});
	});
}
