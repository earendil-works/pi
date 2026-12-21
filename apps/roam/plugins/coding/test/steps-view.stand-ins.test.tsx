// The steps view in the coding app's session area (`plugins/transcript/steps-view.tsx`, opened by a run's line,
// `rows/activity-row.tsx`; Max's Ticker spec, "Opening the steps") on page stand-ins (`coding-stand-ins.tsx`), at a
// phone's width (a sheet over the transcript, the address kept) and a desktop's (a pane beside the conversation), on
// calls written into the session's conversation as Durable would (`test/conversation-stand-in.ts`): a press on a run's
// line showing its summary opens the view at the run's end, on a desktop a history step to
// `~side/pi.transcript.steps/<conversation>/<run>` (the run named by its first step's id), its steps in order, none
// opened; the line keeps `aria-expanded` while the view shows its run, and drops it once the view closes; a line turned
// back to a step opens the view at that step, opened (on a desktop `/<step>` in the address); a step opens to its Input
// and Output (a tool without a card: its arguments as JSON, its text), a failed one marked failed and opening to its
// Error (marked as one), described by its failure's first line; while the run goes on, its new steps come into the open
// view. A long output's lines and its scrolling in a browser: `steps-view.test.ts` (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type JsonObject, sessionOf } from "@earendil-works/pi-roam/v1";
import { DESKTOP, PHONE, ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import type { PageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { codingStandIns, DEPLOY_FIX, P3, PI, sessionModels } from "../../../test/coding-stand-ins.tsx";
import { type ConversationStandIn, conversationStandIn } from "../../../test/conversation-stand-in.ts";
import { pathTo } from "../../../test/page-tools.ts";
import { CodingApp } from "../contract.ts";

/** The steps view's part: its pane is `side:<part>`, its address piece `~side/<part>/…`. */
const STEPS = "pi.transcript.steps";

/** The run's line (the last one). */
const LINE = "[data-transcript-activity]";

/** A finished call to write: its tool, its arguments, its result's text, and whether it failed. */
type Written = { readonly tool: string; readonly args: JsonObject; readonly result: string; readonly isError?: true };

let page: PageStandIns | undefined;
let conversations: ConversationStandIn | undefined;

afterEach(async () => {
	// The harness closes also when the page's close throws (its errors), after the page.
	const previous = conversations;
	conversations = undefined;
	try {
		await page?.close(context);
	} finally {
		page = undefined;
		await previous?.close(context);
	}
});

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

/** The address of Deploy fix in the coding app with its piece `piece` (none: no piece). */
function address(piece: readonly string[] = []): string {
	return pathTo([PI, P3, DEPLOY_FIX], `${piece.length === 0 ? "" : `/-/${piece.join("/")}`}?app=${CodingApp}`);
}

/** Writes `calls` into Deploy fix's main conversation, then the turn's `answer` when given. */
async function write(calls: readonly Written[], answer?: string): Promise<void> {
	const { writes } = conversations!;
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
	async function deployFix(): Promise<PageStandIns> {
		conversations = await conversationStandIn(sessionOf(DEPLOY_FIX), context);
		page = await codingStandIns(
			// The tools plugin's page facet draws the built-in tools' steps (bash's as a terminal).
			{
				address: address(),
				viewport,
				conversations: [conversations],
				serve: [sessionModels()],
				builtIns: ["tools"],
			},
			context,
		);
		await present("[data-transcript]");
		return page;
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
			const seen = page!.log.moves.length;
			await page!.user.click(await present(LINE));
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
				assert.equal(page!.history.url, address(), "a sheet: the address stays");
			} else {
				const to = address(["~side", STEPS, ROOT_CONVERSATION, run!]);
				assert.equal(page!.history.url, to);
				assert.deepEqual(page!.log.moves.slice(seen), [{ kind: "push", to }], "the steps opened: a step");
			}
			assert.ok(
				document.querySelector("[data-transcript-steps] [data-step][data-open]") === null,
				"at its end: no step opened",
			);
			await waitFor(() => assert.equal(expanded(), "true", "pressed while its steps show"));
			await page!.user.click(
				await present(
					viewport.phone ? "[data-sheet-close]" : `[data-coding-area] [data-pane-close='side:${STEPS}']`,
				),
			);
			await waitFor(() => assert.equal(page!.history.url, address()));
			await waitFor(() => assert.equal(expanded(), "false", "no longer pressed once they close"));
			assert.deepEqual(page!.errors, []);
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
			await page!.user.keyboard("{ArrowUp}");
			await waitFor(() => assert.notEqual(line.dataset.value, "done", "turned back from the summary"));
			const newest = line.dataset.value;
			await page!.user.keyboard("{ArrowUp}");
			await waitFor(() => assert.notEqual(line.dataset.value, newest, "turned back past the newest step"));
			const step = line.dataset.value!;
			await page!.user.keyboard("{Enter}");
			const steps = await stepsShown(3);
			assert.deepEqual(
				steps.map((each) => each.id),
				[steps[0]!.id, step, newest],
				"the step turned to: the middle one",
			);
			if (!viewport.phone)
				await waitFor(() =>
					assert.equal(page!.history.url, address(["~side", STEPS, ROOT_CONVERSATION, steps[0]!.id, step])),
				);
			await present(`[data-transcript-steps] [data-step="${step}"][data-open]`);
			await waitFor(() =>
				assert.ok(
					sections(step).some((text) => text.startsWith("Terminal") && text.includes("$ npm test")),
					"its command opened",
				),
			);
			assert.deepEqual(page!.errors, []);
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
			await page!.user.click(await present(LINE));
			const [passed, failed] = (await stepsShown(2)).map((step) => step.id);
			const item = (id: string | undefined) => `[data-transcript-steps] [data-step="${id}"]`;
			const text = (selector: string) => document.querySelector(selector)?.textContent ?? "";
			// A tool without a card: its name and first short argument; a failure described by its first line.
			assert.match(text(`${item(passed)} button`), /^lookup npm test$/);
			assert.match(text(`${item(failed)} button`), /^lookup npm run lint\s*lint: 3 problems, Failed$/);
			assert.equal(document.querySelector<HTMLElement>(item(failed))?.dataset.status, "failed");
			await page!.user.click(await present(`${item(passed)} button`));
			await waitFor(() => assert.equal(sections(passed!).length, 2, "its two sections"));
			const opened = sections(passed!);
			assert.ok(opened[0]?.startsWith("Input") && opened[0].includes("npm test"), `its input: ${opened[0]}`);
			assert.ok(
				opened[1]?.startsWith("Output") && opened[1].includes("building\n2 passed"),
				`its output: ${opened[1]}`,
			);
			await page!.user.click(await present(`${item(failed)} button`));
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
			assert.deepEqual(page!.errors, []);
		});

		it(`while the run goes on, its new steps come into the open view (${form})`, async () => {
			await deployFix();
			await conversations!.writes.run({ conversation: ROOT_CONVERSATION, running: true }, context);
			await write([{ tool: "bash", args: { command: "npm test" }, result: "2 passed" }]);
			await page!.user.click(await present(`${LINE}[data-active]`));
			await stepsShown(1);
			const run = shownRun();
			await write([{ tool: "bash", args: { command: "git status" }, result: "clean" }]);
			const steps = await stepsShown(2);
			assert.equal(shownRun(), run, "the same run");
			assert.deepEqual(
				steps.map((step) => step.tool),
				["bash", "bash"],
			);
			await conversations!.writes.run({ conversation: ROOT_CONVERSATION, running: false }, context);
			assert.deepEqual(page!.errors, []);
		});
	});
}
