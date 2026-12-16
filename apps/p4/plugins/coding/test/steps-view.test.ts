// The steps view in the coding app's session area (`plugins/transcript/steps-view.tsx`, opened by a run's line,
// `rows/activity-row.tsx`; Max's Ticker spec, "Opening the steps"), at a phone's width (a view of the strip) and a
// desktop's (a pane beside the conversation), on a call `test/plugins/transcript-answer` writes as Durable would: a long
// output scrolls sideways in its block on a phone and wraps on a desktop, cut to its first 12 lines until Show more
// opens it. The line's press, its steps, a step's sections and a run going on, on page
// stand-ins: `steps-view.stand-ins.test.tsx` (ERNDL-1768). Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type JsonObject } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, type OpenedPage, PHONE, type Viewport } from "@earendil-works/p4/v1/testing";
import { areaWorld, noErrors } from "../../../test/coding-area.ts";
import type { CodingWorld } from "../../../test/coding-world.ts";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";

/** The looks: a phone's width and a desktop's. */
const LOOKS: readonly { readonly name: string; readonly viewport: Viewport }[] = [
	{ name: "400", viewport: PHONE },
	{ name: "1300", viewport: DESKTOP },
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

for (const { name, viewport } of LOOKS) {
	describe(`the steps view at ${name} px`, { skip: BROWSER_SKIP }, () => {
		it("a long output scrolls sideways on a phone and wraps on a desktop, its first 12 lines until Show more", async () => {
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
				// Only the phone's code block scrolls sideways. On a desktop the wide line takes several rows.
				const sideways = `[...document.querySelectorAll('${output} *')].filter((e) => e.scrollWidth > e.clientWidth + 1 && !["visible", "hidden", "clip"].includes(getComputedStyle(e).overflowX))`;
				const code = `document.querySelector('${output} code')`;
				if (viewport.phone) {
					assert.ok(
						await page.browser.evaluate(
							`${sideways}.every((e) => e.closest("[data-code-snippet]") !== null) && ${sideways}.length > 0`,
						),
						"the long line scrolls sideways inside its block",
					);
				} else {
					assert.equal(await page.browser.evaluate(`${sideways}.length`), 0, "nothing scrolls sideways");
					assert.ok(
						await page.browser.evaluate(
							`${code}.getBoundingClientRect().height > 12 * parseFloat(getComputedStyle(${code}).lineHeight)`,
						),
						"the long line wraps",
					);
				}
				const down = `[...document.querySelectorAll('${output} *')].some((e) => e.scrollHeight > e.clientHeight + 1 && !["visible", "hidden", "clip"].includes(getComputedStyle(e).overflowY))`;
				assert.equal(await page.browser.evaluate(down), false, "nothing scrolls down in the output");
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
	});
}
