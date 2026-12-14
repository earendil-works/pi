// The coding tools' cards in the steps view of the coding app's session area, at a phone's width and a desktop's, on
// calls written as Durable writes them (`cards-page.ts`, `test/steps-page.ts`): a failed call's step says what went
// wrong in the card's words ("No such file: server/secrets.json"), how it failed at the end of its title's line, never
// cut ("exit 127", else "Failed"), and opens to its error without Durable's diagnostics block, nowhere on the page; a
// read cut short says so in a quiet line; a read of a picture opens to the picture alone, which opens the viewer as a
// history step (pushState) that Back closes, and Download saves it through a link; a command's step is one terminal
// block: the command once, its output's last ten lines (as written: empty lines and trailing spaces kept) until "Show
// all N lines", a timeout's reason under it in the negative colour, a spilled output's file in a quiet line, its word
// and time at the end of its title's line; every block's lines whole, a long one scrolling sideways inside it and
// nothing else scrolling sideways; an edit's step shows its Changes as a diff (added and removed lines marked, their
// fills as wide as the widest line, a closed preview drawing only the lines it shows), a write's its Content, each
// colored in its file's language, neither the tool's sentence. Shots in `SHOTS` (`coding-cards-<case>-<width>`).
// Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, type OpenedPage, PHONE, SHOTS } from "@earendil-works/p4/v1/testing";
import { areaWorld, moved, noErrors } from "../../../test/coding-area.ts";
import { historyMoves } from "../../../test/page-tools.ts";
import { openStep, showSteps, step, write } from "../../../test/steps-page.ts";
import { BUILD_OUTPUT, CHANGES, COMMANDS, EDIT_DIFF, FAILING, imageRead } from "./cards-page.ts";

/** What step `index` shows: its button's words, its blocks' labels and lines, its quiet and failure lines. */
type Shown = {
	readonly button: string;
	readonly end: string;
	readonly labels: readonly string[];
	readonly lines: readonly string[];
	readonly prompt: string | null;
	readonly toggle: string | null;
	readonly notes: readonly string[];
	readonly error: string | null;
	readonly spilled: string | null;
};

/** What step `index` shows (`Shown`). */
function shown(page: OpenedPage, index: number): Promise<Shown> {
	return page.browser.evaluate(`(() => {
		const item = document.querySelector(${JSON.stringify(step(index))});
		const text = (selector) => item.querySelector(selector)?.innerText ?? null;
		return {
			button: item.querySelector("button").textContent,
			end: [...item.querySelectorAll("[data-step-failure], [data-step-time]")].map((part) => part.textContent).join(""),
			labels: [...item.querySelectorAll("section")].map((section) => section.firstElementChild.textContent),
			lines: [...item.querySelectorAll("section")].map((section) =>
				section.querySelector("[data-tools-code-lines], [data-step-code], [data-transcript-images]")?.innerText ?? ""),
			prompt: text("[data-tools-code-prompt]"),
			toggle: text("[data-tools-code] > button[aria-expanded]"),
			notes: [...item.querySelectorAll("[data-step-note]")].map((note) => note.textContent),
			error: text("[data-tools-command-error]"),
			spilled: text("[data-tools-command-spilled]"),
		};
	})()`);
}

/** Whether the picture viewer shows. */
const VIEWER_SHOWN = `document.querySelector("[data-transcript-viewer]")?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`;

/** Whether the page shows Durable's diagnostics block anywhere. */
const HARNESS_SHOWN = `document.body.innerText.includes("<harness>") || document.body.innerText.includes("[error]")`;

/** Whether nothing in the steps view scrolls sideways but a code block's lines. */
const NO_SIDEWAYS = `![...document.querySelectorAll("[data-transcript-steps] *")].some((e) => e.scrollWidth > e.clientWidth + 1 && !["visible", "hidden", "clip"].includes(getComputedStyle(e).overflowX) && e.closest("[data-code-snippet]") === null)`;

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
				const [read, edit, bash] = await Promise.all([0, 1, 2].map((index) => shown(page, index)));
				assert.match(read!.button, /^Read secrets\.jsonNo such file: server\/secrets\.json/);
				// A failure without a card's word says Failed, as a step row does.
				assert.equal(read!.end, ", Failed,  · 12ms");
				assert.deepEqual(read!.labels, ["Error"]);
				assert.equal(
					read!.lines[0],
					"ENOENT: no such file or directory, open '/home/kim/webshop/server/secrets.json'",
				);
				assert.match(edit!.button, /^Edited package\.jsonCould not find the exact text in package\.json/);
				assert.deepEqual(edit!.labels, ["Changes", "Error"], "what it asked for, then why it failed");
				assert.equal(edit!.lines[0], '@@\n-"version": "9.9.9"\n+"version": "2.3.2"');
				assert.match(edit!.lines[1] ?? "", /^Could not find the exact text in package\.json/);
				assert.match(bash!.button, /^Ran \.\/deploy\.sh --dry-run\/bin\/bash: line 1/);
				assert.equal(bash!.end, ", exit 127,  · 240ms");
				assert.deepEqual(bash!.labels, ["Terminal"]);
				assert.equal(bash!.prompt, "$ ./deploy.sh --dry-run");
				assert.equal(bash!.lines[0], "/bin/bash: line 1: ./deploy.sh: No such file or directory");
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
				assert.equal(await page.browser.evaluate(HARNESS_SHOWN), false, "no diagnostics block anywhere");
				// Opus, merge recheck: a step's own part was followed by "No output.": its part says what it shows, so
				// a failed edit's panel ends with its error.
				const panels = await page.browser.evaluate<readonly string[]>(
					`${JSON.stringify([0, 1, 2].map(step))}.map((at) => document.querySelector(at + ' [role="region"]').innerText.trimEnd())`,
				);
				assert.ok(
					panels.every((panel) => !panel.includes("No output.")),
					`nothing after a part: ${panels.join(" | ")}`,
				);
				const error = (edit!.lines[1] ?? "").trimEnd();
				assert.ok(error !== "" && panels[1]!.endsWith(error), "a failed edit's panel ends with its error");
				const marked = await page.browser.evaluate<number>(
					`document.querySelectorAll('[data-transcript-steps] section:is([data-step-error], [data-tools-code-error])').length`,
				);
				assert.equal(marked, 3, "each error marked as one");
				await page.browser.settled("[data-transcript-steps]");
				await page.browser.screenshot(join(SHOTS, `coding-cards-failed-${width}.png`));
				noErrors(w);
			} finally {
				await w.close();
			}
		});

		// Opus question 1, answered: a reader must tell a read was partial.
		it("a read cut short says so in a quiet line under its output; other notes say nothing", async () => {
			const { w } = await areaWorld(viewport);
			try {
				const { page } = w;
				const showing = "Showing lines 1-2000 of 5000. Use offset=2001 to continue.";
				await write(
					w,
					[
						{
							tool: "read",
							args: { path: "big.log" },
							result: "line 1\nline 2",
							diagnostics: [
								{ severity: "info", code: "truncated", message: showing },
								{ severity: "warn", code: "truncated", message: "Output truncated: 3 lines dropped" },
								{ severity: "info", message: "said nothing new" },
							],
						},
					],
					"Read it.",
				);
				await showSteps(page, 1);
				await openStep(page, 0);
				const read = await shown(page, 0);
				// Without Durable's hint to the model: the reader reads on with Show all, not with an offset.
				assert.deepEqual(read.notes, ["Showing lines 1-2000 of 5000.", "Output truncated: 3 lines dropped"]);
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
				const read = await shown(page, 0);
				assert.match(read.button, /^Read logo\.pngpublic\/logo\.png, 20ms$/, "described by its path");
				assert.deepEqual(read.labels, ["Image"], "the picture alone: no output, no note");
				// Astra and Opus, merge recheck: a picture with no text was followed by "No output.".
				const panel = await page.browser.evaluate<string>(
					`document.querySelector(${JSON.stringify(`${step(0)} [role="region"]`)}).innerText.trim()`,
				);
				assert.equal(panel, "Image", "the picture is the output: nothing after it");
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

		// Astra must 6: Download fetched the blob URL (refused by the page's connect-src) and fell back to a new window.
		it("Download saves the picture shown through a link to its loaded URL: no fetch, no new window", async () => {
			const { w } = await areaWorld(viewport);
			try {
				const { page } = w;
				await write(w, [imageRead()], "Read it.");
				await showSteps(page, 1);
				await openStep(page, 0);
				await page.browser.click(`${step(0)} [data-transcript-images] button`);
				await page.browser.wait(
					`document.querySelector("[data-transcript-viewer] img[data-image-viewer-picture]")?.naturalWidth === 192`,
				);
				const src = await page.browser.evaluate<string>(
					`document.querySelector("[data-transcript-viewer] img[data-image-viewer-picture]").src`,
				);
				await page.browser.evaluate(`(() => {
					window.attempts = [];
					window.blocked = [];
					document.addEventListener("securitypolicyviolation", (event) => window.blocked.push(event.effectiveDirective));
					const click = HTMLAnchorElement.prototype.click;
					HTMLAnchorElement.prototype.click = function () {
						if (this.hasAttribute("download")) return void window.attempts.push(["download", this.download, this.href]);
						return click.call(this);
					};
					window.open = (url) => { window.attempts.push(["window", url]); return null; };
				})()`);
				await page.browser.click("[data-transcript-viewer-save]");
				await page.browser.wait("window.attempts.length > 0");
				const tried = await page.browser.evaluate(`({ attempts: window.attempts, blocked: window.blocked })`);
				assert.deepEqual(tried, { attempts: [["download", "image-1.png", src]], blocked: [] });
				noErrors(w);
			} finally {
				await w.close();
			}
		});

		it("a command's step: one terminal block, the command once, its output's last lines until Show all, its word and time", async () => {
			const { w } = await areaWorld(viewport);
			try {
				const { page } = w;
				await write(w, COMMANDS, "The build fails.");
				await showSteps(page, COMMANDS.length);
				for (let index = 0; index < COMMANDS.length; index++) await openStep(page, index);
				const [build, listing, upload] = await Promise.all([0, 1, 2].map((index) => shown(page, index)));
				assert.equal(build!.end, ", exit 1,  · 2.3s");
				assert.deepEqual(build!.labels, ["Terminal"], "no Input section");
				assert.equal(build!.prompt, "$ npm run build 2>&1 | tail -40");
				assert.equal(build!.lines[0], BUILD_OUTPUT.split("\n").slice(-10).join("\n"), "its last ten lines");
				assert.equal(build!.toggle, "Show all 38 lines");
				assert.equal(listing!.end, ", 61ms");
				assert.equal(listing!.toggle, "Show all 400 lines");
				assert.equal(listing!.spilled, "The whole output is in /tmp/pi-bash-1a2b3c.log");
				assert.equal(
					await page.browser.evaluate(`document.querySelector('${step(0)} section').dataset.toolsCodeError`),
					"",
					"the failed command's block marked",
				);
				// Opus M1, Astra must 4: a timeout says why, apart from the output it printed before.
				assert.match(upload!.button, /^Ran \.\/upload\.shCommand timed out after 30 seconds/);
				assert.equal(upload!.end, ", timed out,  · 30s");
				assert.equal(upload!.lines[0], "uploading dist/app.js\nuploading dist/app.css");
				assert.equal(upload!.error, "Command timed out after 30 seconds");
				assert.equal(upload!.toggle, null, "two lines: nothing to open");
				assert.equal(await page.browser.evaluate(NO_SIDEWAYS), true, "nothing scrolls sideways but code");
				await page.browser.settled("[data-transcript-steps]");
				await page.browser.screenshot(join(SHOTS, `coding-cards-command-${width}.png`));
				await page.browser.click(`${step(0)} [data-tools-code] > button[aria-expanded]`);
				await page.browser.wait(
					`document.querySelector('${step(0)} [data-tools-code-lines]').innerText.split("\\n").length === 38`,
				);
				assert.equal((await shown(page, 0)).toggle, "Show the last 10 lines");
				noErrors(w);
			} finally {
				await w.close();
			}
		});

		// Astra should: trimming the output lost its empty lines and trailing spaces, and miscounted its lines.
		it("a command's output shows as written: its empty lines and trailing spaces counted and kept", async () => {
			const { w } = await areaWorld(viewport);
			try {
				const { page } = w;
				const output = `${Array.from({ length: 10 }, (_, index) => `line ${index + 1}`).join("\n")}  \n\n\n`;
				await write(w, [{ tool: "bash", args: { command: "cat fixture" }, result: output }], "Printed.");
				await showSteps(page, 1);
				await openStep(page, 0);
				assert.equal((await shown(page, 0)).toggle, "Show all 12 lines");
				await page.browser.click(`${step(0)} [data-tools-code] > button[aria-expanded]`);
				await page.browser.wait(
					`document.querySelector('${step(0)} [data-tools-code-lines]').textContent === ${JSON.stringify(output.slice(0, -1))}`,
				);
				noErrors(w);
			} finally {
				await w.close();
			}
		});

		it("one long line stays whole, scrolling sideways in its block: nothing to open", async () => {
			const { w } = await areaWorld(viewport);
			try {
				const { page } = w;
				const line = "x".repeat(6000);
				await write(w, [{ tool: "bash", args: { command: "cat bundle.min.js" }, result: line }], "Printed.");
				await showSteps(page, 1);
				await openStep(page, 0);
				assert.equal((await shown(page, 0)).toggle, null, "one line: nothing to open");
				assert.equal(
					await page.browser.evaluate<string>(
						`document.querySelector('${step(0)} [data-tools-code-lines]').textContent`,
					),
					line,
					"the line whole",
				);
				assert.equal(
					await page.browser.evaluate(
						`[...document.querySelectorAll('${step(0)} [data-code-snippet] *')].some((e) => e.scrollWidth > e.clientWidth + 1 && !["visible", "hidden", "clip"].includes(getComputedStyle(e).overflowX))`,
					),
					true,
					"it scrolls sideways in its block",
				);
				assert.equal(await page.browser.evaluate(NO_SIDEWAYS), true, "nothing else scrolls sideways");
				noErrors(w);
			} finally {
				await w.close();
			}
		});

		it("an edit's step shows its Changes as a diff, a write's its Content: never the tool's sentence", async () => {
			const { w } = await areaWorld(viewport);
			try {
				const { page } = w;
				await write(w, CHANGES, "Fixed the import.");
				await showSteps(page, CHANGES.length);
				for (let index = 0; index < CHANGES.length; index++) await openStep(page, index);
				const [edit, written] = await Promise.all([0, 1].map((index) => shown(page, index)));
				assert.deepEqual(edit!.labels, ["Changes"], "its changes alone: no input, no sentence");
				const marked = await page.browser.evaluate<string[]>(
					`[...document.querySelectorAll('${step(0)} [data-diff]')].map((line) => line.dataset.diff)`,
				);
				assert.deepEqual(marked, ["same", "same", "same", "remove", "add", "same", "same"]);
				// Every line's fill as wide as the widest line, also where the code scrolls sideways (a phone).
				assert.equal(
					await page.browser.evaluate(`(() => {
						const lines = document.querySelector('${step(0)} [data-tools-code-lines]');
						return [...lines.querySelectorAll("[data-diff]")].every((line) => line.offsetWidth === lines.offsetWidth)
							&& lines.scrollWidth <= lines.offsetWidth;
					})()`),
					true,
					"a diff's fills span its widest line",
				);
				assert.equal(edit!.lines[0], EDIT_DIFF);
				assert.deepEqual(written!.labels, ["Content"]);
				assert.match(written!.lines[0] ?? "", /^\/\/ The webshop's design tokens\./);
				assert.equal(
					await page.browser.evaluate(
						`document.querySelector("[data-transcript-steps]").textContent.includes("Successfully")`,
					),
					false,
				);
				// Colored in the files' languages: JavaScript's `import` in the diff, TypeScript's `export` in the content.
				for (const [index, word] of [
					[0, "import"],
					[1, "export"],
				] as const)
					await page.browser.wait(
						`[...document.querySelectorAll('${step(index)} [data-tools-code-lines] span[style]')].some((span) => span.textContent === "${word}" && span.style.color.includes("keyword"))`,
					);
				await page.browser.settled("[data-transcript-steps]");
				await page.browser.screenshot(join(SHOTS, `coding-cards-changes-${width}.png`));
				noErrors(w);
			} finally {
				await w.close();
			}
		});

		// Astra should: a closed 12-line preview of a 2,000-line diff mounted every line.
		it("a long diff's closed preview draws only the lines it shows, the rest on Show all", async () => {
			const { w } = await areaWorld(viewport);
			try {
				const { page } = w;
				const removed = Array.from(
					{ length: 1000 },
					(_, index) => `-${String(index + 1).padStart(4)} old ${index}`,
				);
				const added = Array.from({ length: 1000 }, (_, index) => `+${String(index + 1).padStart(4)} new ${index}`);
				const diff = [...removed, ...added].join("\n");
				await write(
					w,
					[{ tool: "edit", args: { path: "snapshot.txt", edits: [] }, result: "ok", details: { diff } }],
					"Replaced.",
				);
				await showSteps(page, 1);
				await openStep(page, 0);
				const count = `document.querySelectorAll('${step(0)} [data-diff]').length`;
				assert.equal(await page.browser.evaluate(count), 12, "its first twelve lines");
				assert.equal((await shown(page, 0)).toggle, "Show all 2000 lines");
				await page.browser.click(`${step(0)} [data-tools-code] > button[aria-expanded]`);
				await page.browser.wait(`${count} === 2000`);
				noErrors(w);
			} finally {
				await w.close();
			}
		});
	});
}
