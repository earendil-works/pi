// Code mode's step in the steps view of the coding app's session area (`plugins/transcript/script-detail.tsx`) on page
// stand-ins (`coding-stand-ins.tsx`), on calls written into Deploy fix's conversation as Durable would
// (`test/conversation-stand-in.ts`): the calls' count and failures, each call a step by its own tool's card (the coding
// tools', `test/plugins/coding-side`'s) or the generic words for a tool without one, a failed one marked with its word
// (a command's exit code mode kept), a stopped one's word not a failure, each with its time; opening to its description,
// input and error, or as the calls of the run open (a write's content, an edit's changes, a command's terminal), saying
// its output isn't kept once over without it (also for a call over while its script runs), that it waits while it
// waits, and nothing after a card's own part; a script a restart cut shows its error once; and the script's output
// without code mode's header. One line per call measured at both widths, a failed call's word in sight beside a long
// name and the icons' colours stay in the browser: `plugins/transcript/test/script-detail.test.ts` (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { DESKTOP, ids, PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { PageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { at, codingStandIns, DEPLOY_FIX, P3, PI, sessionModels } from "../../../test/coding-stand-ins.tsx";
import { type ConversationStandIn, conversationStandIn } from "../../../test/conversation-stand-in.ts";
import codingSide from "../../../test/plugins/coding-side/web.tsx";

/** A script's nested call as code mode's result lists it: its tool, its arguments' text, how it ended, its time. */
type Listed = {
	readonly name: string;
	readonly args: string;
	readonly status: "ok" | "error" | "cancelled";
	readonly error?: string;
	readonly durationMs?: number;
};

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

/** Plan, a note in Deploy fix the reader may read: what the agent's `open` shows. */
const plan = ids.thing("plan", DocumentKind);

/** Deploy fix's page at `viewport`, its conversation written into, the steps' cards drawn. */
async function deployFix(viewport: typeof DESKTOP = DESKTOP): Promise<PageStandIns> {
	conversations = await conversationStandIn(sessionOf(DEPLOY_FIX), context);
	page = await codingStandIns(
		{
			address: at([PI, P3, DEPLOY_FIX]),
			viewport,
			conversations: [conversations],
			serve: [sessionModels()],
			// The coding tools' cards (the tools plugin's), the agents' `open` card (the harness plugin's), and the test
			// cards' `side_open`.
			builtIns: ["tools", "harness"],
			facets: [{ name: "coding-side", facet: codingSide }],
			thingsInDeployFix: [{ thing: plan, kind: DocumentKind.name, name: "Plan", ticks: ["read"] }],
		},
		context,
	);
	await present("[data-transcript]");
	return page;
}

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

/** Writes a code mode call running `code`, its result `output` listing `calls`, ended as `ended` says. */
function script(
	code: string,
	output: string,
	calls: readonly Listed[],
	ended: "completed" | "failed" = "completed",
): Promise<null> {
	const details = { calls: calls.map((call, index) => ({ id: index + 1, ...call })) };
	return conversations!.writes.call(
		{
			tool: "codemode",
			what: "",
			args: JSON.stringify({ code }),
			result: output,
			details: JSON.stringify(details),
			isError: ended === "failed",
		},
		context,
	);
}

/** The script's step in the steps view. */
const STEP = '[data-transcript-steps] [data-transcript-step="codemode"]';

/** Opens the script's step in the steps view from its run's line, its detail drawn (a running one is open already). */
async function openScript(): Promise<void> {
	await page!.user.click(await present("[data-transcript-activity]"));
	const step = await present(STEP);
	if (!step.hasAttribute("data-open")) await page!.user.click(await present(`${STEP} button`));
	await present(`${STEP} [data-transcript-script]`);
}

/** The script's call `index` (0-based). */
function item(index: number): string {
	return `${STEP} [data-transcript-nested]:nth-child(${index + 1})`;
}

/** The text call `index`'s opened part shows, once it shows `shows`. */
async function opened(index: number, shows: string): Promise<string> {
	const region = `${item(index)} [role="region"]`;
	await waitFor(() => assert.ok(document.querySelector(region)?.textContent?.includes(shows), `${region}: ${shows}`));
	return document.querySelector(region)?.textContent ?? "";
}

/** Opens the script's call `index` and answers its opened text once it shows `shows`. */
async function openCall(index: number, shows: string): Promise<string> {
	await page!.user.click(await present(`${item(index)} button`));
	return opened(index, shows);
}

/**
 * What the script's step shows of its calls: the count's label, each call's words and what is pinned at its line's end
 * (the hidden comma before a failure's word included).
 */
function shownCalls(): { readonly count: string; readonly lines: string[]; readonly ends: string[] } {
	const step = document.querySelector(STEP)!;
	const items = [...step.querySelectorAll("[data-transcript-nested]")];
	return {
		count: step.querySelector("[data-transcript-script-calls]")?.textContent ?? "",
		lines: items.map((each) => each.querySelector("button > span > span:first-child")?.textContent ?? ""),
		ends: items.map((each) =>
			[...each.querySelectorAll("button [data-step-failure], button [data-step-ended], button [data-step-time]")]
				.map((part) => part.textContent)
				.join(""),
		),
	};
}

/** A script's read of x.txt, its arguments as the test writer takes them (an object's JSON). */
const READ_X = JSON.stringify({ path: "x.txt" });

/** The script's calls: two reads, the second failing, and the test cards' `side_open` and a tool without a card. */
const CALLS: readonly Listed[] = [
	{ name: "read", args: '{"path":"server/config.json"}', status: "ok", durationMs: 4 },
	{
		name: "read",
		args: '{"path":"server/secrets.json"}',
		status: "error",
		error: "ENOENT: no such file or directory, open 'server/secrets.json'",
	},
	{ name: "side_open", args: '{"what":"it"}', status: "ok" },
	{ name: "mystery", args: "{}", status: "ok" },
];

/** A script's coding tools' calls, kept whole: a write, an edit, a command that exited 42, and a stopped call. */
const CODING_CALLS: readonly Listed[] = [
	{ name: "write", args: JSON.stringify({ path: "greet.ts", content: "export const GREETING = 17;" }), status: "ok" },
	{
		name: "edit",
		args: JSON.stringify({ path: "greet.ts", edits: [{ oldText: "17", newText: "42" }] }),
		status: "ok",
	},
	{
		name: "bash",
		args: JSON.stringify({ command: "exit 42" }),
		status: "error",
		error: "Command exited with code 42",
		durationMs: 37,
	},
	{ name: "mystery", args: JSON.stringify({ name: "example" }), status: "cancelled", durationMs: 12 },
];

/** What isn't kept of a call over without its output. */
const NOT_KEPT = "This call's output isn't kept after it ends.";

describe("code mode's step in the steps view", () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`shows each call by its tool's card, a failed one marked (${form})`, async () => {
			await deployFix(viewport);
			await script("await tools.read({ path: 'server/config.json' })", "ok", CALLS);
			await openScript();
			await waitFor(() => assert.equal(shownCalls().lines.length, 4, "the script's four calls"));
			const shown = shownCalls();
			assert.equal(shown.count, "4 calls, 1 failed", "the calls' count names the failed one");
			// The coding tools' and the test cards' words; the generic words for a tool without a card.
			assert.deepEqual(shown.lines, ["Read config.json", "Read secrets.json", "Opened it", "mystery"]);
			// How a call failed and how long it took (code mode lists a call's time), the hidden commas included.
			assert.deepEqual(shown.ends, [", 4ms", ", Failed", "", ""]);
			assert.equal(document.querySelector<HTMLElement>(item(1))?.dataset.status, "failed", "the failed call marked");
			assert.deepEqual(page!.errors, []);
		});
	}

	it("opens a failed call to its error, a settled one to its path and what wasn't kept", async () => {
		await deployFix();
		await script("await tools.read({ path: 'server/config.json' })", "ok", CALLS);
		await openScript();
		const failed = await openCall(1, "ENOENT");
		assert.ok(failed.startsWith("Error"), failed);
		assert.ok(failed.includes("ENOENT: no such file or directory, open 'server/secrets.json'"), failed);
		// read's card has no input (its path is its description): the path, then that its output went as it ended.
		assert.equal(await openCall(0, "server/config.json"), `server/config.json${NOT_KEPT}`);
		assert.deepEqual(page!.errors, []);
	});

	// Astra, round 1: Durable drops a call's streamed output as the call ends, while its script goes on.
	it("a read over while its script runs says its output isn't kept, never that it had none", async () => {
		await deployFix();
		const read = (step: "start" | "end") =>
			conversations!.writes.nested({ call: "probe", tool: "read", args: READ_X, step }, context);
		await read("start");
		await openScript();
		await openCall(0, "streamed bytes");
		await read("end");
		await waitFor(() => assert.equal(document.querySelector<HTMLElement>(item(0))?.dataset.status, "done"));
		assert.equal(await opened(0, "x.txt"), `x.txt${NOT_KEPT}`);
		assert.deepEqual(page!.errors, []);
	});

	// Astra, merge recheck: a waiting call was told its output had gone.
	it("a waiting call of a running script says it waits, not that its output is gone", async () => {
		await deployFix();
		await conversations!.writes.nested({ call: "probe", tool: "read", args: READ_X, step: "wait" }, context);
		await openScript();
		assert.equal(await openCall(0, "x.txt"), "x.txtWaiting", "a waiting call says it waits");
		assert.deepEqual(page!.errors, []);
	});

	// Astra, merge recheck: a script's write, edit and command opened to their path alone, and a command's exit was
	// "Failed".
	it("a script's write, edit and command open as calls of the run do; its failure and stop named at the line's end", async () => {
		await deployFix();
		await script("// review", "ok", CODING_CALLS);
		await openScript();
		await waitFor(() => assert.equal(shownCalls().ends.length, 4, "the script's four calls"));
		assert.deepEqual(shownCalls().ends, ["", "", ", exit 42,  · 37ms", ", Canceled,  · 12ms"]);
		assert.ok(
			document.querySelector(`${STEP} [data-transcript-nested="mystery"] [data-step-failure]`) === null,
			"a stop is no failure",
		);
		const write = await openCall(0, "export const GREETING = 17;");
		assert.ok(write.endsWith(NOT_KEPT), write);
		const edit = await openCall(1, "42");
		assert.ok(edit.includes("17") && edit.includes("42"), `an edit's changes: ${edit}`);
		const command = await openCall(2, "exit 42");
		assert.ok(command.includes("Command exited with code 42"), `its error: ${command}`);
		assert.deepEqual(page!.errors, []);
	});

	// Astra, merge recheck: a waiting call drawn by its card's part said no "Waiting".
	it("a waiting script command shows its terminal and that it waits", async () => {
		await deployFix();
		await conversations!.writes.nested(
			{ call: "probe", tool: "bash", args: '{"command":"pwd"}', step: "wait" },
			context,
		);
		await openScript();
		const command = await openCall(0, "pwd");
		assert.ok(command.endsWith("Waiting"), `a waiting call says it waits: ${command}`);
		assert.deepEqual(page!.errors, []);
	});

	// Opus, merge recheck: a script's call drawn by its card's own part (`CallDetail`) was followed by the not-kept note.
	it("a script's call drawn by its card's own part says nothing after it", async () => {
		await deployFix();
		const to = { kind: "person", person: ids.person("anna"), name: "Anna" } as const;
		for (const step of ["start", "settle"] as const)
			await conversations!.writes.shown({ call: "s1", things: [plan], to, step }, context);
		await openScript();
		await page!.user.click(await present(`${item(0)} button`));
		await present(`${item(0)} [role="region"] [data-things-shown]`);
		const text = document.querySelector(`${item(0)} [role="region"]`)?.textContent ?? "";
		assert.ok(!text.includes("isn't kept"), `nothing after a card's own part: ${text}`);
		assert.deepEqual(page!.errors, []);
	});

	// Astra, merge recheck: a step drawn by its card's part (the script's own, here a restart's error) was followed by
	// "No output.".
	it("a script a restart cut shows its error once, nothing after it", async () => {
		await deployFix();
		const cut = [{ severity: "error", code: "interrupted", message: "A restart cut the call." }];
		await conversations!.writes.call(
			{
				tool: "codemode",
				what: "",
				args: JSON.stringify({ code: "// inspect" }),
				result: "",
				isError: true,
				diagnostics: JSON.stringify(cut),
			},
			context,
		);
		await openScript();
		const region = `${STEP} [role="region"]`;
		await waitFor(() => assert.ok(document.querySelector(region)?.textContent?.includes("A restart cut the call.")));
		const text = document.querySelector(region)?.textContent ?? "";
		assert.ok(text.endsWith("OutputA restart cut the call."), `its error, nothing after it: ${text}`);
		assert.deepEqual(page!.errors, []);
	});

	it("shows the script's output below its source, without code mode's header", async () => {
		await deployFix();
		// The result's text, "done": a word the source doesn't hold.
		await script(
			'text(["d", "o", "n", "e"].join(""))',
			"Script completed\nWall time 0.1 seconds\nOutput:\n\ndone",
			[],
		);
		await openScript();
		// The result is committed whole: once the opened step draws its script, its output is drawn.
		const text = document.querySelector(`${STEP} [data-transcript-script]`)?.parentElement?.textContent ?? "";
		assert.ok(text.includes("done"), "the script's output shows below its source");
		assert.ok(!text.includes("Script completed") && !text.includes("Wall time"), text);
		assert.deepEqual(page!.errors, []);
	});
});
