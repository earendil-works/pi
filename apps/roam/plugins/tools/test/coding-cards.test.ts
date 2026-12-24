// The coding tools' cards in the steps view of the coding app's session area in a browser, at a phone's width and a
// desktop's, on calls written as Durable writes them (`cards-page.ts`, `test/steps-page.ts`): what only a browser lays
// out or loads: a failed step's exit code whole at the end of its title's line; a read of a picture opens to the
// picture alone, which opens the viewer as a history step (pushState) that Back closes (on a phone above the steps
// sheet, in its entry: Back closes both), and Download saves it through a
// link; a command's block scrolls nothing sideways but its code, its whole output's lines drawn one a line, as written
// (empty lines and trailing spaces kept); one long line wraps at both widths, nothing scrolling sideways and nothing
// to open; an edit's diff
// fills across its block, its long lines wrapped, the edit and the write colored in their files' languages. Where the files are on
// the session's machine (`~/p3`, Deploy fix's folder): a read picture's file chip opens the picture full screen;
// Open in tab takes it to the File pane (the viewer gone), whose picture opens full screen in turn, Back closing it; a
// command's path at a line opens its file there, the line marked and in sight (one naming no file says so at the link). The
// cards' words, blocks, toggles and marks at both widths are in component tests (`coding-cards.component.test.tsx`,
// ERNDL-1768). Shots
// in `SHOTS` (`coding-cards-<case>-<width>`). Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, type OpenedPage, PHONE, SHOTS } from "@earendil-works/pi-roam/v1/testing";
import { areaWorld, moved, noErrors } from "../../../test/coding-area.ts";
import type { CodingWorld } from "../../../test/coding-world.ts";
import { homeFolder } from "../../../test/home-folder.ts";
import { historyMoves } from "../../../test/page-tools.ts";
import { openStep, png, showSteps, step, type Written, write } from "../../../test/steps-page.ts";
import { CHANGES, COMMANDS, FAILING } from "./cards-page.ts";

/** A read of a picture: the image, and Durable's note on it. */
function imageRead(): Written {
	return {
		tool: "read",
		args: { path: "public/logo.png" },
		result: "",
		image: png(192, 128),
		diagnostics: [{ severity: "info", code: "image", message: "Read image file [image/png]." }],
		durationMs: 20,
	};
}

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

/** Whether the File pane shows file `name`'s picture, loaded. */
const fileShown = (name: string) =>
	`[...document.querySelectorAll("[data-files-file] [data-files-image]")].some((image) => image.alt === ${JSON.stringify(name)} && image.naturalWidth === 192 && image.checkVisibility())`;

/** Whether the File pane's picture shows full screen. */
const FILE_VIEWER_SHOWN = `document.querySelector("[data-files-viewer]")?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`;

/**
 * Writes `~/p3/public/logo.png` (Deploy fix's folder) and a read of it, shows its step opened, and waits until the step
 * names the file with its chip (the session's machine named it).
 */
async function logoRead(w: CodingWorld): Promise<void> {
	const folder = await homeFolder(w.page.server, "p3/public");
	await writeFile(join(folder, "logo.png"), Buffer.from(png(192, 128), "base64"));
	await write(w, [imageRead()], "Here is the logo.");
	await showSteps(w.page, 1);
	await openStep(w.page, 0);
	await w.page.browser.wait(
		`document.querySelector(${JSON.stringify(`${step(0)} [data-step-file] [data-mention-open]`)}) !== null`,
	);
}

/** Whether the page shows Durable's diagnostics block anywhere. */
const HARNESS_SHOWN = `document.body.innerText.includes("<harness>") || document.body.innerText.includes("[error]")`;

/** Whether nothing in the steps view scrolls sideways but a code block's lines. */
const NO_SIDEWAYS = `![...document.querySelectorAll("[data-transcript-steps] *")].some((e) => e.scrollWidth > e.clientWidth + 1 && !["visible", "hidden", "clip"].includes(getComputedStyle(e).overflowX) && e.closest("[data-code-snippet]") === null)`;

for (const viewport of [PHONE, DESKTOP]) {
	const width = viewport.phone ? 400 : 1300;
	describe(`the coding tools' cards at ${width} px`, { skip: BROWSER_SKIP }, () => {
		// The phone's run: what only a browser lays out. What the step says, its error and its marks, at both widths:
		// `coding-cards.component.test.tsx`.
		it(
			"a failed step's exit code shows whole at the end of its title's line",
			{ skip: !viewport.phone },
			async () => {
				const { w } = await areaWorld(viewport);
				try {
					const { page } = w;
					await write(w, FAILING, "Three things failed.");
					await showSteps(page, FAILING.length);
					for (let index = 0; index < FAILING.length; index++) await openStep(page, index);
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
					assert.equal(await page.browser.evaluate(HARNESS_SHOWN), false, "no diagnostics block shown");
					await page.browser.settled("[data-transcript-steps]");
					await page.browser.screenshot(join(SHOTS, `coding-cards-failed-${width}.png`));
					noErrors(w);
				} finally {
					await w.close();
				}
			},
		);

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
				assert.match(panel, /\nImage$/, "the picture is the output, after the file's chip: nothing after it");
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
				// On a phone the steps view is a sheet already: the viewer opens above it in the sheets' one entry.
				await moved(page, seen, viewport.phone ? [] : ["pushState"], "the viewer opened: a step");
				// Grown from its thumbnail onto the dark stage: the shot once the flight ended.
				await page.browser.wait(`document.getAnimations().every((animation) => animation.playState !== "running")`);
				await page.browser.screenshot(join(SHOTS, `coding-cards-viewer-${width}.png`));
				await page.browser.back();
				await page.browser.wait(`!(${VIEWER_SHOWN})`);
				// On a phone Back closes the sheets' stack: the viewer and the steps sheet under it.
				assert.equal(
					(await page.browser.history()).index,
					viewport.phone ? index - 1 : index,
					"Back closed the viewer, the page as it was",
				);
				await page.browser.wait(
					`(document.querySelector(${JSON.stringify(picture)}) !== null) === ${!viewport.phone}`,
				);
				noErrors(w);
			} finally {
				await w.close();
			}
		});

		it("a read picture's file opens from the viewer, its tab's picture full screen in turn, Back closing it", async () => {
			const { w } = await areaWorld(viewport);
			try {
				const { page } = w;
				await logoRead(w);
				await page.browser.click(`${step(0)} [data-transcript-images] button`);
				await page.browser.wait(VIEWER_SHOWN);
				await page.browser.wait(`document.getAnimations().every((animation) => animation.playState !== "running")`);
				await page.browser.screenshot(join(SHOTS, `coding-cards-viewer-file-${width}.png`));
				await page.browser.click("[data-transcript-viewer-open]");
				await page.browser.wait(`!(${VIEWER_SHOWN})`);
				await page.browser.wait(fileShown("logo.png"));
				await page.browser.settled("[data-files-file]");
				await page.browser.screenshot(join(SHOTS, `coding-cards-file-tab-${width}.png`));
				const seen = (await historyMoves(page)).length;
				const index = (await page.browser.history()).index;
				await page.browser.click("[data-files-file] [data-files-picture-open]");
				await page.browser.wait(FILE_VIEWER_SHOWN);
				await moved(page, seen, ["pushState"], "full screen: a step");
				assert.equal(
					await page.browser.evaluate(`document.querySelector("[data-files-viewer-open]") === null`),
					true,
					"in its tab already: no Open in tab",
				);
				await page.browser.back();
				await page.browser.wait(`!(${FILE_VIEWER_SHOWN})`);
				assert.equal((await page.browser.history()).index, index, "Back closed it, the tab as it was");
				await page.browser.wait(fileShown("logo.png"));
				noErrors(w);
			} finally {
				await w.close();
			}
		});

		it("a read picture's step names its file with a chip that opens the picture full screen, then Open in tab opens the file", async () => {
			const { w } = await areaWorld(viewport);
			try {
				const { page } = w;
				await logoRead(w);
				await page.browser.settled("[data-transcript-steps]");
				await page.browser.screenshot(join(SHOTS, `coding-cards-image-file-${width}.png`));
				await page.browser.click(`${step(0)} [data-step-file] [data-mention-open]`);
				await page.browser.wait(FILE_VIEWER_SHOWN);
				await page.browser.wait(`document.querySelector("[data-files-viewer] img")?.naturalWidth === 192`);
				await page.browser.click("[data-files-viewer-open]");
				await page.browser.wait(`document.querySelector("[data-files-viewer]") === null`);
				await page.browser.wait(fileShown("logo.png"));
				noErrors(w);
			} finally {
				await w.close();
			}
		});

		it(
			"a command's path at a line opens its file at that line, marked and in sight; one naming no file says so",
			{ skip: viewport.phone },
			async () => {
				const { w } = await areaWorld(viewport);
				try {
					const { page } = w;
					const folder = await homeFolder(page.server, "p3/src");
					const text = Array.from({ length: 300 }, (_, at) => `export const line${at + 1} = ${at + 1};`).join(
						"\n",
					);
					await writeFile(join(folder, "app.ts"), text);
					const output = "src/app.ts:150:3 - error TS2304: Cannot find name 'x'.\nsrc/gone.ts:3:1 - error";
					await write(w, [{ tool: "bash", args: { command: "tsc" }, result: output, isError: true }], "It fails.");
					await showSteps(page, 1);
					await openStep(page, 0);
					const link = `${step(0)} [data-tools-path="src/app.ts"]`;
					const gone = `${step(0)} [data-tools-path="src/gone.ts"]`;
					await page.browser.wait(`document.querySelector(${JSON.stringify(link)}) !== null`);
					// Both link from their form; a press on the one naming no file searches, says so at the link, and keeps it.
					await page.browser.click(gone);
					await page.browser.wait(
						`document.querySelector("[data-files-link-none]")?.textContent.includes("src/gone.ts") === true`,
					);
					assert.equal(
						await page.browser.evaluate(`document.querySelector(${JSON.stringify(gone)}) !== null`),
						true,
					);
					for (const type of ["keyDown", "keyUp"])
						await page.browser.call("Input.dispatchKeyEvent", {
							type,
							key: "Escape",
							code: "Escape",
							windowsVirtualKeyCode: 27,
						});
					assert.equal(
						await page.browser.evaluate(`document.querySelector("[data-files-file]") === null`),
						true,
						"a path naming no file opens nothing",
					);
					await page.browser.click(link);
					const mark = `[data-files-file] [data-files-text] [data-files-line-mark="150"]`;
					await page.browser.wait(`document.querySelector(${JSON.stringify(mark)}) !== null`);
					// In sight: inside the pane's scroller, the scroller moved to it.
					await page.browser.wait(`(() => {
						const mark = document.querySelector(${JSON.stringify(mark)}).getBoundingClientRect();
						const body = document.querySelector("[data-files-file] [data-files-status]");
						const box = body.getBoundingClientRect();
						return body.scrollTop > 0 && mark.top >= box.top && mark.bottom <= box.bottom;
					})()`);
					await page.browser.settled("[data-files-file]");
					await page.browser.screenshot(join(SHOTS, `coding-cards-line-${width}.png`));
					noErrors(w);
				} finally {
					await w.close();
				}
			},
		);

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
				// Saved under its file's name: the read's picture is that file.
				assert.deepEqual(tried, { attempts: [["download", "logo.png", src]], blocked: [] });
				noErrors(w);
			} finally {
				await w.close();
			}
		});

		// The phone's run: nothing scrolling sideways but code, and the whole output's lines as drawn. The block's words,
		// lines and toggles at both widths: `coding-cards.component.test.tsx`.
		it(
			"a command's block scrolls nothing sideways but its code, its whole output's lines drawn one a line",
			{ skip: !viewport.phone },
			async () => {
				const { w } = await areaWorld(viewport);
				try {
					const { page } = w;
					await write(w, COMMANDS, "The build fails.");
					await showSteps(page, COMMANDS.length);
					for (let index = 0; index < COMMANDS.length; index++) await openStep(page, index);
					assert.equal(await page.browser.evaluate(NO_SIDEWAYS), true, "nothing scrolls sideways but code");
					await page.browser.settled("[data-transcript-steps]");
					const fold = await page.browser.evaluate(`(() => {
						const block = document.querySelector('${step(0)} [data-tools-code]');
						const code = block.querySelector('[data-code-snippet]').getBoundingClientRect();
						const button = block.querySelector('button[aria-expanded]');
						const target = button.getBoundingClientRect();
						const label = document.createRange();
						label.selectNodeContents(button.firstChild);
						return { inset: label.getBoundingClientRect().left - code.left, gap: target.top - code.bottom, height: target.height };
					})()`);
					assert.deepEqual(fold, { inset: 0, gap: 2, height: 48 }, "a flush disclosure with a full phone target");
					await page.browser.screenshot(join(SHOTS, `coding-cards-command-${width}.png`));
					await page.browser.click(`${step(0)} [data-tools-code] > button[aria-expanded]`);
					await page.browser.wait(
						`document.querySelector('${step(0)} [data-tools-code-lines]').innerText.split("\\n").length === 38`,
					);
					noErrors(w);
				} finally {
					await w.close();
				}
			},
		);

		// Astra should: trimming the output lost its empty lines and trailing spaces, and miscounted its lines.
		// The phone's run; the desktop's is in component tests.
		it(
			"a command's output shows as written: its empty lines and trailing spaces counted and kept",
			{ skip: !viewport.phone },
			async () => {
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
			},
		);

		it("one long line wraps: nothing scrolls sideways, nothing to open", async () => {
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
					false,
					"it wraps: nothing scrolls sideways",
				);
				assert.equal(await page.browser.evaluate(NO_SIDEWAYS), true, "nothing else scrolls sideways");
				noErrors(w);
			} finally {
				await w.close();
			}
		});

		// The phone's run: a diff's fills across its block, its long lines wrapped, and the code's colors
		// (a block colors the lines in view). Its marks and texts at both widths: `coding-cards.component.test.tsx`.
		it(
			"an edit's diff fills span its block; the edit and the write colored in their files' languages",
			{ skip: !viewport.phone },
			async () => {
				const { w } = await areaWorld(viewport);
				try {
					const { page } = w;
					await write(w, CHANGES, "Fixed the import.");
					await showSteps(page, CHANGES.length);
					for (let index = 0; index < CHANGES.length; index++) await openStep(page, index);
					// Every line's fill across the block, its lines wrapped (a phone).
					assert.equal(
						await page.browser.evaluate(`(() => {
						const lines = document.querySelector('${step(0)} [data-tools-code-lines]');
						return [...lines.querySelectorAll("[data-diff]")].every((line) => line.offsetWidth === lines.offsetWidth)
							&& lines.scrollWidth <= lines.offsetWidth;
					})()`),
						true,
						"a diff's fills span its block",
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
			},
		);
	});
}
