// The coding tools' cards in the steps view of the coding app's session area, at a phone's width and a desktop's, on
// calls written as Durable writes them (`cards-page.ts`): a failed call's step says what went wrong in the card's words
// ("No such file: server/secrets.json"), a failed command's exit code at the end of its title's line, never cut ("exit
// 127"), and opens to its error without Durable's diagnostics block, nowhere on the page; a read of a picture opens to
// the picture alone, which opens the viewer as a history step (pushState) that Back closes; a command's step is one
// terminal block: the command once, its output's last ten lines until "Show all N lines", a spilled output's file in a
// line, its exit code and time at the end of its title's line; an edit's step shows what changed as a diff (added and
// removed lines marked), a write's the content written, neither the tool's sentence. Shots in `SHOTS`
// (`coding-cards-<case>-<width>`). Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, type OpenedPage, PHONE, SHOTS } from "@earendil-works/p4/v1/testing";
import { areaWorld, moved, noErrors } from "../../../test/coding-area.ts";
import { historyMoves } from "../../../test/page-tools.ts";
import {
	BUILD_OUTPUT,
	CHANGES,
	COMMANDS,
	EDIT_DIFF,
	FAILING,
	imageRead,
	openStep,
	showSteps,
	step,
	write,
} from "./cards-page.ts";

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
				assert.match(bash!.button, /^Ran \.\/deploy\.sh --dry-run\/bin\/bash: line 1.*, exit 127, {2}· 240ms$/);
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
				assert.deepEqual(bash!.sections, [
					"Terminal$ ./deploy.sh --dry-run\n/bin/bash: line 1: ./deploy.sh: No such file or directory",
				]);
				assert.equal(await page.browser.evaluate(HARNESS_SHOWN), false, "no diagnostics block anywhere");
				const marked = await page.browser.evaluate<number>(
					`document.querySelectorAll('[data-transcript-steps] section:is([data-step-error], [data-tools-command="failed"])').length`,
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
				assert.match(read.button, /^Read logo\.pngImage, 20ms$/);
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

		it("a command's step: one terminal block, the command once, its output's last lines until Show all, its exit code and time", async () => {
			const { w } = await areaWorld(viewport);
			try {
				const { page } = w;
				await write(w, COMMANDS, "The build fails.");
				await showSteps(page, COMMANDS.length);
				for (let index = 0; index < COMMANDS.length; index++) await openStep(page, index);
				const ends = await page.browser.evaluate<{ failure: string | null; time: string | null }[]>(
					`[...document.querySelectorAll("[data-transcript-steps] [data-step]")].map((item) => ({
						failure: item.querySelector("[data-step-failure]")?.textContent ?? null,
						time: item.querySelector("[data-step-time]")?.textContent ?? null,
					}))`,
				);
				assert.deepEqual(ends, [
					{ failure: ", exit 1", time: ",  · 2.3s" },
					{ failure: null, time: ", 61ms" },
				]);
				const blocks = await page.browser.evaluate<
					{ sections: number; code: string; toggle: string; note: string | null }[]
				>(
					`[...document.querySelectorAll("[data-transcript-steps] [data-step]")].map((item) => ({
						sections: item.querySelectorAll("section").length,
						code: item.querySelector("[data-tools-command] code").textContent,
						toggle: item.querySelector("[data-tools-command] button[aria-expanded]")?.textContent ?? "",
						note: item.querySelector("[data-tools-command-spilled]")?.textContent ?? null,
					}))`,
				);
				const build = BUILD_OUTPUT.split("\n");
				assert.deepEqual(
					blocks[0],
					{
						sections: 1,
						code: ["$ npm run build 2>&1 | tail -40", ...build.slice(-10)].join("\n"),
						toggle: "Show all 38 lines",
						note: null,
					},
					"the command once, then its last ten lines; no Input section",
				);
				assert.equal(blocks[1]?.toggle, "Show all 400 lines");
				assert.equal(blocks[1]?.note, "The whole output is in /tmp/pi-bash-1a2b3c.log");
				assert.equal(
					await page.browser.evaluate(
						`document.querySelector('${step(0)} [data-tools-command]').dataset.toolsCommand`,
					),
					"failed",
				);
				// Nothing in a block scrolls sideways: the long command wraps.
				const scrolls = `[...document.querySelectorAll("[data-tools-command] *")].some((e) => e.scrollWidth > e.clientWidth + 1 && !["visible", "hidden"].includes(getComputedStyle(e).overflowX))`;
				assert.equal(await page.browser.evaluate(scrolls), false, "nothing scrolls sideways");
				await page.browser.settled("[data-transcript-steps]");
				await page.browser.screenshot(join(SHOTS, `coding-cards-command-${width}.png`));
				await page.browser.click(`${step(0)} [data-tools-command] button[aria-expanded]`);
				await page.browser.wait(
					`document.querySelector('${step(0)} [data-tools-command] code').textContent.split("\\n").length === 39`,
				);
				assert.equal(
					await page.browser.text(`${step(0)} [data-tools-command] button[aria-expanded]`),
					"Show the last 10 lines",
				);
				noErrors(w);
			} finally {
				await w.close();
			}
		});

		it("an edit's step shows what changed as a diff, a write's the content written: never the tool's sentence", async () => {
			const { w } = await areaWorld(viewport);
			try {
				const { page } = w;
				await write(w, CHANGES, "Fixed the import.");
				await showSteps(page, CHANGES.length);
				for (let index = 0; index < CHANGES.length; index++) await openStep(page, index);
				const [edit, written] = await Promise.all([0, 1].map((index) => stepTexts(page, index)));
				// The diff alone (no input, no sentence), its long lines wrapped, perhaps cut until Show more.
				assert.equal(edit!.sections.length, 1);
				assert.ok(edit!.sections[0]?.startsWith(`Output${EDIT_DIFF}`), edit!.sections[0]);
				const marked = await page.browser.evaluate<string[]>(
					`[...document.querySelectorAll('${step(0)} [data-diff]')].map((line) => line.dataset.diff)`,
				);
				assert.deepEqual(marked, ["same", "same", "same", "remove", "add", "same", "same"]);
				assert.equal(written!.sections.length, 1, "the content alone");
				assert.ok(written!.sections[0]?.startsWith("Input// The webshop's design tokens."), written!.sections[0]);
				assert.equal(
					await page.browser.evaluate(
						`document.querySelector("[data-transcript-steps]").textContent.includes("Successfully")`,
					),
					false,
				);
				await page.browser.settled("[data-transcript-steps]");
				await page.browser.screenshot(join(SHOTS, `coding-cards-changes-${width}.png`));
				noErrors(w);
			} finally {
				await w.close();
			}
		});
	});
}
