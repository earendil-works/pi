// The steps view in the coding app's session area (`plugins/transcript/steps-view.tsx`, opened by a run's line,
// `rows/activity-row.tsx`; Max's Ticker spec, "Opening the steps"), at a phone's width (a view of the strip) and a
// desktop's (a pane beside the conversation), on calls `test/plugins/transcript-answer` writes as Durable would: a press
// on a run's line showing its summary opens the view at the run's end, a history step to
// `~side/pi.transcript.steps/<conversation>/<run>` (the run named by its first step's id), its steps in order, none
// opened; the line keeps `aria-expanded` while the view shows its run, and drops it once the view closes; a line turned
// back to a step opens the view at that step, opened (`/<step>` in the address); a step opens to its Input and Output as
// code (a tool without a card: its arguments as JSON, its text), a failed one marked failed and opening to its Error
// (marked as one), described by its failure's first line; a long output keeps its lines whole, a long one scrolling
// sideways in its block (never wrapped, nothing scrolling down), cut to its first 12 until Show more opens it; while the run goes on, its new steps come into the open view. Skipped without `P4_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type JsonObject } from "@earendil-works/p4/v1";
import {
	BROWSER_SKIP,
	DESKTOP,
	type OpenedPage,
	PHONE,
	ROOT_CONVERSATION,
	SHOTS,
	type Viewport,
} from "@earendil-works/p4/v1/testing";
import { address, areaWorld, moved, noErrors, sidePane } from "../../../test/coding-area.ts";
import type { CodingWorld } from "../../../test/coding-world.ts";
import { at, historyMoves } from "../../../test/page-tools.ts";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";

/** The steps view's part: its pane is `side:<part>`, its address piece `~side/<part>/…`. */
const STEPS = "pi.transcript.steps";

/** The looks: a phone's width and a desktop's. */
const LOOKS: readonly { readonly name: string; readonly viewport: Viewport; readonly phone: boolean }[] = [
	{ name: "400", viewport: PHONE, phone: true },
	{ name: "1300", viewport: DESKTOP, phone: false },
];

/** A finished call to write: its tool, its arguments, its result's text, and whether it failed. */
type Written = { readonly tool: string; readonly args: JsonObject; readonly result: string; readonly isError?: true };

/** Writes `calls` into Deploy fix's main conversation, then the turn's `answer` when given. */
function write(w: CodingWorld, calls: readonly Written[], answer?: string): Promise<void> {
	return w.page.server.host.root(async (ctx) => {
		const writer = await ctx.get(TranscriptAnswer, { session: w.deployFix });
		for (const { tool, args, result, isError } of calls)
			await writer.call(
				{ tool, what: "", result, args: JSON.stringify(args), ...(isError === undefined ? {} : { isError }) },
				ctx,
			);
		if (answer !== undefined) await writer.answer({ text: answer }, ctx);
	}, context);
}

/** Starts or ends a run of Deploy fix's main conversation (the agent busy, or idle). */
function running(w: CodingWorld, on: boolean): Promise<void> {
	return w.page.server.host.root(async (ctx) => {
		const writer = await ctx.get(TranscriptAnswer, { session: w.deployFix });
		await writer.run({ conversation: ROOT_CONVERSATION, running: on }, ctx);
	}, context);
}

/** The run's line (the last one). */
const LINE = "[data-transcript-activity]";

/** An expression: the steps the view shows, in order, as `<tool>:<id>`. */
const SHOWN_STEPS = `[...document.querySelectorAll("[data-transcript-steps] [data-step]")].map((step) => step.dataset.transcriptStep + ":" + step.dataset.step)`;

/** The steps the view shows: each one's tool and id, in order. */
async function shownSteps(page: OpenedPage): Promise<readonly { readonly tool: string; readonly id: string }[]> {
	const steps = await page.browser.evaluate<string[]>(SHOWN_STEPS);
	return steps.map((step) => {
		const [tool = "", ...id] = step.split(":");
		return { tool, id: id.join(":") };
	});
}

/** The run the view shows (its `data-transcript-steps`). */
function shownRun(page: OpenedPage): Promise<string> {
	return page.browser.evaluate<string>(`document.querySelector("[data-transcript-steps]").dataset.transcriptSteps`);
}

/** Presses ↑ in the focused element: the line turns back one item. */
async function arrowUp(page: OpenedPage): Promise<void> {
	for (const type of ["rawKeyDown", "keyUp"] as const)
		await page.browser.call("Input.dispatchKeyEvent", {
			type,
			key: "ArrowUp",
			code: "ArrowUp",
			windowsVirtualKeyCode: 38,
		});
}

/** The line's item in front (its `data-value`). */
function front(page: OpenedPage): Promise<string> {
	return page.browser.evaluate<string>(`document.querySelector(${JSON.stringify(LINE)}).dataset.value`);
}

/** An expression: the labels and texts of step `id`'s opened sections. */
function sections(id: string): string {
	return `[...document.querySelectorAll('[data-transcript-steps] [data-step="${id}"] section')].map((section) => section.textContent)`;
}

for (const { name, viewport, phone } of LOOKS) {
	describe(`the steps view at ${name} px`, { skip: BROWSER_SKIP }, () => {
		it("a run's line opens its steps at the run's end, a history step to its address, and stays pressed while they show", async () => {
			const { w, deployFix } = await areaWorld(viewport);
			try {
				const { page } = w;
				await write(
					w,
					[
						{ tool: "read", args: { path: "build.mjs" }, result: "export default {};" },
						{ tool: "bash", args: { command: "npm test" }, result: "2 passed" },
					],
					"Fixed.",
				);
				await page.browser.wait(
					`document.querySelector(${JSON.stringify(`${LINE}[aria-expanded="false"]`)}) !== null`,
				);
				const seen = (await historyMoves(page)).length;
				await page.browser.click(LINE);
				await page.browser.wait(`${SHOWN_STEPS}.length === 2`);
				const steps = await shownSteps(page);
				assert.deepEqual(
					steps.map((step) => step.tool),
					["read", "bash"],
					"its steps in order",
				);
				const run = await shownRun(page);
				assert.equal(run, steps[0]!.id, "the run named by its first step");
				await at(page, address(deployFix, ["~side", STEPS, ROOT_CONVERSATION, run]));
				await moved(page, seen, ["pushState"], "the steps opened: a step");
				assert.equal(
					await page.browser.evaluate(
						`document.querySelector("[data-transcript-steps] [data-step][data-open]") === null`,
					),
					true,
					"at its end: no step opened",
				);
				await page.browser.wait(
					`document.querySelector(${JSON.stringify(LINE)}).getAttribute("aria-expanded") === "true"`,
				);
				await page.browser.settled("[data-transcript-steps]");
				await page.browser.screenshot(join(SHOTS, `steps-view-${name}.png`));
				await page.browser.click(
					phone
						? `[data-coding-chip-close='${sidePane(STEPS)}']`
						: `[data-coding-area] [data-pane-close='${sidePane(STEPS)}']`,
				);
				await at(page, address(deployFix));
				await page.browser.wait(
					`document.querySelector(${JSON.stringify(LINE)}).getAttribute("aria-expanded") === "false"`,
				);
				noErrors(w);
			} finally {
				await w.close();
			}
		});

		it("a line turned back to a step opens the view at that step, opened, its address naming it", async () => {
			const { w, deployFix } = await areaWorld(viewport);
			try {
				const { page } = w;
				await write(
					w,
					[
						{ tool: "read", args: { path: "build.mjs" }, result: "export default {};" },
						{ tool: "bash", args: { command: "npm test" }, result: "2 passed" },
						{ tool: "bash", args: { command: "git status" }, result: "clean" },
					],
					"Fixed.",
				);
				await page.browser.wait(`document.querySelector(${JSON.stringify(`${LINE}[data-value="done"]`)}) !== null`);
				// From the summary back past the newest step to the one before it.
				await page.browser.evaluate(`(document.querySelector(${JSON.stringify(LINE)}).focus(), true)`);
				// Focused, the line draws every item (before, only the one in front): each step's and the summary.
				await page.browser.wait(
					`document.querySelectorAll(${JSON.stringify(`${LINE} [data-semantic]`)}).length === 4`,
				);
				await arrowUp(page);
				await page.browser.wait(`document.querySelector(${JSON.stringify(LINE)}).dataset.value !== "done"`);
				const newest = await front(page);
				await arrowUp(page);
				await page.browser.wait(
					`document.querySelector(${JSON.stringify(LINE)}).dataset.value !== ${JSON.stringify(newest)}`,
				);
				const step = await front(page);
				await page.browser.enter();
				await page.browser.wait(`${SHOWN_STEPS}.length === 3`);
				const steps = await shownSteps(page);
				assert.deepEqual(
					steps.map((each) => each.id),
					[steps[0]!.id, step, newest],
					"the step turned to: the middle one",
				);
				await at(page, address(deployFix, ["~side", STEPS, ROOT_CONVERSATION, steps[0]!.id, step]));
				await page.browser.wait(
					`document.querySelector('[data-transcript-steps] [data-step="${step}"][data-open]') !== null`,
				);
				await page.browser.wait(
					`${sections(step)}.some((text) => text.startsWith("Terminal") && text.includes("$ npm test"))`,
				);
				noErrors(w);
			} finally {
				await w.close();
			}
		});

		it("a step opens to its Input and Output; a failed one is marked failed and opens to its Error", async () => {
			const { w } = await areaWorld(viewport);
			try {
				const { page } = w;
				await write(
					w,
					[
						{ tool: "lookup", args: { command: "npm test" }, result: "building\n2 passed" },
						{
							tool: "lookup",
							args: { command: "npm run lint" },
							result: "lint: 3 problems\nsrc/a.ts",
							isError: true,
						},
					],
					"Looked.",
				);
				await page.browser.click(LINE);
				await page.browser.wait(`${SHOWN_STEPS}.length === 2`);
				const [passed, failed] = (await shownSteps(page)).map((step) => step.id);
				const item = (id: string | undefined) => `[data-transcript-steps] [data-step="${id}"]`;
				// A tool without a card: its name and first short argument; a failure described by its first line.
				assert.match(await page.browser.text(`${item(passed)} button`), /^lookup npm test$/);
				assert.match(
					await page.browser.text(`${item(failed)} button`),
					/^lookup npm run lint\s*lint: 3 problems, Failed$/,
				);
				assert.equal(
					await page.browser.evaluate(`document.querySelector('${item(failed)}').dataset.status`),
					"failed",
				);
				await page.browser.click(`${item(passed)} button`);
				await page.browser.wait(`${sections(passed!)}.length === 2`);
				const opened = await page.browser.evaluate<string[]>(sections(passed!));
				assert.ok(opened[0]?.startsWith("Input") && opened[0].includes("npm test"), `its input: ${opened[0]}`);
				assert.ok(
					opened[1]?.startsWith("Output") && opened[1].includes("building\n2 passed"),
					`its output: ${opened[1]}`,
				);
				// The first panel opened for good: while it grows, the second step's button moves under the click.
				await page.browser.wait(
					`document.querySelector("[data-transcript-steps]").getAnimations({ subtree: true }).length === 0`,
				);
				await page.browser.click(`${item(failed)} button`);
				await page.browser.wait(
					`${sections(failed!)}.some((text) => text.startsWith("Error") && text.includes("lint: 3 problems"))`,
				);
				// The error is marked as one, the passed step's output not.
				const marked = (id: string) =>
					page.browser.evaluate<number>(
						`document.querySelectorAll('${item(id)} section[data-step-error]').length`,
					);
				assert.equal(await marked(failed!), 1, "its error marked");
				assert.equal(await marked(passed!), 0, "an output unmarked");
				noErrors(w);
			} finally {
				await w.close();
			}
		});

		it("a long output keeps its lines whole, scrolling sideways in its block, its first ones until Show more", async () => {
			const { w } = await areaWorld(viewport);
			try {
				const { page } = w;
				const lines = Array.from({ length: 40 }, (_, index) => `line ${index + 1}`);
				const result = [`${"wide ".repeat(80)}end`, ...lines].join("\n");
				await write(w, [{ tool: "lookup", args: { command: "cat log" }, result }], "Looked.");
				await page.browser.click(LINE);
				await page.browser.wait(`${SHOWN_STEPS}.length === 1`);
				const [step] = (await shownSteps(page)).map((each) => each.id);
				const item = `[data-transcript-steps] [data-step="${step}"]`;
				await page.browser.click(`${item} button`);
				const output = `${item} section:last-of-type`;
				await page.browser.wait(`document.querySelector('${output} [data-step-code="cut"]') !== null`);
				// The step's panel opened for good: while it grows, Show more moves under the click.
				await page.browser.wait(
					`document.querySelector("[data-transcript-steps]").getAnimations({ subtree: true }).length === 0`,
				);
				// Its long line whole: the code's scroller goes sideways, nothing scrolls down, nothing else sideways.
				const sideways = `[...document.querySelectorAll('${output} *')].filter((e) => e.scrollWidth > e.clientWidth + 1 && !["visible", "hidden", "clip"].includes(getComputedStyle(e).overflowX))`;
				assert.equal(
					await page.browser.evaluate(
						`${sideways}.every((e) => e.closest("[data-code-snippet]") !== null) && ${sideways}.length > 0`,
					),
					true,
					"the long line scrolls sideways inside its block",
				);
				const down = `[...document.querySelectorAll('${output} *')].some((e) => e.scrollHeight > e.clientHeight + 1 && !["visible", "hidden", "clip"].includes(getComputedStyle(e).overflowY))`;
				assert.equal(await page.browser.evaluate(down), false, "nothing scrolls down in the output");
				const code = `document.querySelector('${output} code')`;
				const drawn = `${code}.textContent.split("\\n").length`;
				assert.equal(await page.browser.evaluate(drawn), 12, "its first lines only");
				const box = `document.querySelector('${output} [data-step-code]')`;
				const toggle = `${output} button[aria-expanded]`;
				assert.equal(await page.browser.text(toggle), "Show more");
				await page.browser.click(toggle);
				await page.browser.wait(`${box}.dataset.stepCode === "open"`);
				assert.equal(await page.browser.evaluate(drawn), 41, "opened, all of it");
				assert.equal(await page.browser.text(toggle), "Show less");
				await page.browser.click(toggle);
				await page.browser.wait(`${box}.dataset.stepCode === "cut"`);
				noErrors(w);
			} finally {
				await w.close();
			}
		});

		it("while the run goes on, its new steps come into the open view", async () => {
			const { w } = await areaWorld(viewport);
			try {
				const { page } = w;
				await running(w, true);
				await write(w, [{ tool: "bash", args: { command: "npm test" }, result: "2 passed" }]);
				await page.browser.wait(`document.querySelector(${JSON.stringify(`${LINE}[data-active]`)}) !== null`);
				await page.browser.click(LINE);
				await page.browser.wait(`${SHOWN_STEPS}.length === 1`);
				const run = await shownRun(page);
				await write(w, [{ tool: "bash", args: { command: "git status" }, result: "clean" }]);
				await page.browser.wait(`${SHOWN_STEPS}.length === 2`);
				assert.equal(await shownRun(page), run, "the same run");
				assert.deepEqual(
					(await shownSteps(page)).map((step) => step.tool),
					["bash", "bash"],
				);
				await running(w, false);
				noErrors(w);
			} finally {
				await w.close();
			}
		});
	});
}
