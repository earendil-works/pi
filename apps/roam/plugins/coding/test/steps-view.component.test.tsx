// The steps view in the coding app's session area (`plugins/transcript/steps-view.tsx`, opened by a run's line,
// `rows/activity-row.tsx`; Max's Ticker spec, "Opening the steps") in a page (`test/coding-page.tsx`), at a
// phone's width (a sheet over the transcript, the address kept) and a desktop's (a pane beside the conversation), on
// calls written into the real session's conversation as Durable would (`test/plugins/transcript-answer`): a press on a run's
// line showing its summary opens the view at the run's end, on a desktop a history step to
// `~side/pi.transcript.steps/<conversation>/<run>` (the run named by its first step's id), its steps in order, none
// opened; the line keeps `aria-expanded` while the view shows its run, and drops it once the view closes; a line turned
// back to a step opens the view at that step, opened (on a desktop `/<step>` in the address); a step opens to its Input
// and Output (a tool without a card: its arguments as JSON, its text), a failed one marked failed and opening to its
// Error (marked as one), described by its failure's first line; while the run goes on, its new steps come into the open
// view. A long output's lines and its scrolling in a browser: `steps-view.test.ts` (ERNDL-1768).

// roam-test: plugins test/plugins/transcript-answer

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, PHONE, ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { at, codingPage, written } from "../../../test/coding-page.tsx";
import { LINE, type Written } from "../../../test/steps.ts";
import { here, present } from "../../../test/world-page.tsx";
import { press } from "./app-page.ts";
import { stepsStand } from "./steps-stand.ts";

/** The steps view's part: its pane is `side:<part>`, its address piece `~side/<part>/…`. */
const STEPS = "pi.transcript.steps";

let page: ComponentPage;
let writes: Awaited<ReturnType<typeof written>>;
/** Deploy fix's address in the coding app. */
let chat: string;

/** The address of Deploy fix in the coding app with its piece `piece` (none: no piece). */
function address(piece: readonly string[] = []): string {
	return piece.length === 0 ? chat : chat.replace("?", `/-/${piece.join("/")}?`);
}

/** Writes `calls` into Deploy fix's main conversation, then the turn's `answer` when given. */
async function write(calls: readonly Written[], answer?: string): Promise<void> {
	for (const { tool, args, result, isError } of calls)
		await writes.call(
			{ tool, what: "", result, args: JSON.stringify(args), ...(isError === undefined ? {} : { isError }) },
			context,
		);
	if (answer !== undefined) await writes.answer({ text: answer }, context);
}

/** The steps the view shows: each one's tool and id, in order. */
function shownSteps(): readonly { readonly tool: string; readonly id: string }[] {
	return [...document.querySelectorAll<HTMLElement>("[data-transcript-steps] [data-step]")].map((step) => ({
		tool: step.dataset.transcriptStep ?? "",
		id: step.dataset.step ?? "",
	}));
}

/** The run the view shows (its `data-transcript-steps`). */
function shownRun(): string | undefined {
	return document.querySelector<HTMLElement>("[data-transcript-steps]")?.dataset.transcriptSteps;
}

/** Waits until the view shows `count` steps; answers them. */
async function stepsShown(count: number): Promise<readonly { readonly tool: string; readonly id: string }[]> {
	await waitFor(() => assert.equal(shownSteps().length, count, `${count} steps shown`));
	return shownSteps();
}

/** The labels and texts of step `id`'s opened sections. */
function sections(id: string): string[] {
	return [...document.querySelectorAll(`[data-transcript-steps] [data-step="${id}"] section`)].map(
		(section) => section.textContent ?? "",
	);
}

/** The line's `aria-expanded`. */
function expanded(): string | null | undefined {
	return document.querySelector(LINE)?.getAttribute("aria-expanded");
}

for (const viewport of [PHONE, DESKTOP]) {
	const form = viewport.phone ? "phone" : "desktop";

	/** Deploy fix's page at this width, its conversation written into. */
	async function deployFix(): Promise<void> {
		const made = await codingPage(
			// The tools plugin's page facet draws the built-in tools' steps (bash's as a terminal).
			{ viewport, conversations: true, builtIns: ["tools"] },
			({ pi, p3, deployFix }) => ({ address: at([pi, p3, deployFix]) }),
		);
		page = made.page;
		chat = here();
		await present("[data-transcript]");
		writes = await written(page, made.deployFix);
	}

	describe(`the steps view (${form})`, () => {
		it(`a run's line opens its steps at the run's end, a history step to its address, and stays pressed while they show (${form})`, async () => {
			await deployFix();
			await write(
				[
					{ tool: "read", args: { path: "build.mjs" }, result: "export default {};" },
					{ tool: "bash", args: { command: "npm test" }, result: "2 passed" },
				],
				"Fixed.",
			);
			await present(`${LINE}[aria-expanded="false"]`);
			const seen = page.moves.length;
			await press(page, LINE);
			const steps = await stepsShown(2);
			assert.deepEqual(
				steps.map((step) => step.tool),
				["read", "bash"],
				"its steps in order",
			);
			const run = shownRun();
			assert.equal(run, steps[0]!.id, "the run named by its first step");
			if (viewport.phone) {
				assert.ok(
					document.querySelector('[data-sheet-frame="drawer"] [data-transcript-steps]') !== null,
					"on a phone in a sheet over the transcript",
				);
				assert.equal(here(), address(), "a sheet: the address stays");
			} else {
				const to = address(["~side", STEPS, ROOT_CONVERSATION, run!]);
				assert.equal(here(), to);
				assert.deepEqual(page.moves.slice(seen), [{ kind: "push", to }], "the steps opened: a step");
			}
			assert.ok(
				document.querySelector("[data-transcript-steps] [data-step][data-open]") === null,
				"at its end: no step opened",
			);
			await waitFor(() => assert.equal(expanded(), "true", "pressed while its steps show"));
			await press(
				page,
				viewport.phone ? "[data-sheet-close]" : `[data-coding-area] [data-pane-close='side:${STEPS}']`,
			);
			await waitFor(() => assert.equal(here(), address()));
			await waitFor(() => assert.equal(expanded(), "false", "no longer pressed once they close"));
		});

		it(`a line turned back to a step opens the view at that step, opened, its address naming it (${form})`, async () => {
			await deployFix();
			await write(
				[
					{ tool: "read", args: { path: "build.mjs" }, result: "export default {};" },
					{ tool: "bash", args: { command: "npm test" }, result: "2 passed" },
					{ tool: "bash", args: { command: "git status" }, result: "clean" },
				],
				"Fixed.",
			);
			const line = await present(`${LINE}[data-value="done"]`);
			// From the summary back past the newest step to the one before it.
			line.focus();
			// Focused, the line draws every item (before, only the one in front): each step's and the summary.
			await waitFor(() =>
				assert.equal(document.querySelectorAll(`${LINE} [data-semantic]`).length, 4, "every item"),
			);
			await page.user.keyboard("{ArrowUp}");
			await waitFor(() => assert.notEqual(line.dataset.value, "done", "turned back from the summary"));
			const newest = line.dataset.value;
			await page.user.keyboard("{ArrowUp}");
			await waitFor(() => assert.notEqual(line.dataset.value, newest, "turned back past the newest step"));
			const step = line.dataset.value!;
			await page.user.keyboard("{Enter}");
			const steps = await stepsShown(3);
			assert.deepEqual(
				steps.map((each) => each.id),
				[steps[0]!.id, step, newest],
				"the step turned to: the middle one",
			);
			if (!viewport.phone)
				await waitFor(() => assert.equal(here(), address(["~side", STEPS, ROOT_CONVERSATION, steps[0]!.id, step])));
			await present(`[data-transcript-steps] [data-step="${step}"][data-open]`);
			await waitFor(() =>
				assert.ok(
					sections(step).some((text) => text.startsWith("Terminal") && text.includes("$ npm test")),
					"its command opened",
				),
			);
		});

		it(`a step opens to its Input and Output; a failed one is marked failed and opens to its Error (${form})`, async () => {
			await deployFix();
			await write(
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
			await press(page, LINE);
			const [passed, failed] = (await stepsShown(2)).map((step) => step.id);
			const item = (id: string | undefined) => `[data-transcript-steps] [data-step="${id}"]`;
			const text = (selector: string) => document.querySelector(selector)?.textContent ?? "";
			// A tool without a card: its name and first short argument; a failure described by its first line.
			assert.match(text(`${item(passed)} button`), /^lookup npm test$/);
			assert.match(text(`${item(failed)} button`), /^lookup npm run lint\s*lint: 3 problems, Failed$/);
			assert.equal(document.querySelector<HTMLElement>(item(failed))?.dataset.status, "failed");
			await press(page, `${item(passed)} button`);
			await stepsStand();
			await waitFor(() => assert.equal(sections(passed!).length, 2, "its two sections"));
			const parts = sections(passed!);
			assert.ok(parts[0]?.startsWith("Input") && parts[0].includes("npm test"), `its input: ${parts[0]}`);
			assert.ok(
				parts[1]?.startsWith("Output") && parts[1].includes("building\n2 passed"),
				`its output: ${parts[1]}`,
			);
			await press(page, `${item(failed)} button`);
			await waitFor(() =>
				assert.ok(
					sections(failed!).some((each) => each.startsWith("Error") && each.includes("lint: 3 problems")),
					"its error opened",
				),
			);
			// The error is marked as one, the passed step's output not.
			const marked = (id: string) => document.querySelectorAll(`${item(id)} section[data-step-error]`).length;
			assert.equal(marked(failed!), 1, "its error marked");
			assert.equal(marked(passed!), 0, "an output unmarked");
		});

		it(`while the run goes on, its new steps come into the open view (${form})`, async () => {
			await deployFix();
			await writes.run({ conversation: ROOT_CONVERSATION, running: true }, context);
			await write([{ tool: "bash", args: { command: "npm test" }, result: "2 passed" }]);
			await press(page, `${LINE}[data-active]`);
			await stepsShown(1);
			const run = shownRun();
			await write([{ tool: "bash", args: { command: "git status" }, result: "clean" }]);
			const steps = await stepsShown(2);
			assert.equal(shownRun(), run, "the same run");
			assert.deepEqual(
				steps.map((step) => step.tool),
				["bash", "bash"],
			);
			await writes.run({ conversation: ROOT_CONVERSATION, running: false }, context);
		});
	});
}
