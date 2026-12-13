// Code mode's step in the steps view of the coding app's session area (`script-detail.tsx`), opened: the script, the
// calls' count and failures, each call a step on one line by its own tool's card (`test/plugins/coding-side`'s or the
// coding tools'), or the generic words for a tool without one, a failed one marked with its word (a command's exit
// code mode kept) in sight and its own icon's colour, a stopped one's word neutral, each with its time; opening to its
// description, input and error, or as the calls of the run open (a write's content, an edit's changes, a command's
// terminal), saying its output isn't kept once over without it (also for a call over while its script runs) and that
// it waits while it waits; and the script's output without code mode's header, at both widths.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, PHONE, type Viewport } from "@earendil-works/p4/v1/testing";
import { areaWorld, makeNotes, noErrors } from "../../../test/coding-area.ts";
import type { CodingWorld } from "../../../test/coding-world.ts";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";

/** A script's nested call as code mode's result lists it: its tool, its arguments' text, how it ended, its time. */
type Listed = {
	readonly name: string;
	readonly args: string;
	readonly status: "ok" | "error" | "cancelled";
	readonly error?: string;
	readonly durationMs?: number;
};

/**
 * Writes a code mode call running `code`, its result `output` listing `calls`, ended as `ended` says, into Deploy fix's
 * conversation.
 */
function script(
	w: CodingWorld,
	code: string,
	output: string,
	calls: readonly Listed[],
	ended: "completed" | "failed" = "completed",
): Promise<void> {
	return w.page.server.host.root(async (ctx) => {
		const writer = await ctx.get(TranscriptAnswer, { session: w.deployFix });
		const details = { calls: calls.map((call, index) => ({ id: index + 1, ...call })) };
		await writer.call(
			{
				tool: "codemode",
				what: "",
				args: JSON.stringify({ code }),
				result: output,
				details: JSON.stringify(details),
				isError: ended === "failed",
			},
			ctx,
		);
	}, context);
}

/** The script's step in the steps view. */
const STEP = '[data-transcript-steps] [data-transcript-step="codemode"]';

/** Opens the script's step in the steps view from its run's line, its detail drawn and settled. */
async function openedScript(w: CodingWorld): Promise<void> {
	await openScript(w);
	await w.page.browser.settled(STEP);
}

/** Opens the script's step in the steps view from its run's line, its detail drawn (a running one never settles). */
async function openScript(w: CodingWorld): Promise<void> {
	await w.page.browser.click("[data-transcript-activity]");
	await w.page.browser.click(`${STEP} button`);
	await w.page.browser.wait(`document.querySelector('${STEP} [data-transcript-script]') !== null`);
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

/** A failed script's calls: a read that went well, and a read of a file with a long generated name that failed. */
const LONG_FAILED: readonly Listed[] = [
	{ name: "read", args: '{"path":"good.json"}', status: "ok" },
	{
		name: "read",
		args: JSON.stringify({ path: `generated_${"long_".repeat(16)}config.json` }),
		status: "error",
		error: "ENOENT",
	},
];

/**
 * What the script's step shows of its calls: the count's label, each call's words and what is pinned at its line's end
 * (the hidden comma before a failure's word included), and the words' height in lines.
 */
type ShownCalls = {
	readonly count: string;
	readonly lines: readonly string[];
	readonly ends: readonly string[];
	readonly heights: readonly number[];
};

/** Reads the calls' label and lines. */
function shownCalls(w: CodingWorld): Promise<ShownCalls> {
	return w.page.browser.evaluate<ShownCalls>(`(() => {
		const step = document.querySelector('${STEP}');
		const items = [...step.querySelectorAll("[data-transcript-nested]")];
		const titles = items.map((item) => item.querySelector("button > span > span:first-child"));
		return {
			count: step.querySelector("[data-transcript-script-calls]").textContent,
			lines: titles.map((title) => title.textContent),
			ends: items.map((item) =>
				[...item.querySelectorAll("button [data-step-failure], button [data-step-ended], button [data-step-time]")]
					.map((part) => part.textContent)
					.join(""),
			),
			heights: titles.map((title) => title.getBoundingClientRect().height / parseFloat(getComputedStyle(title).lineHeight)),
		};
	})()`);
}

/** Opens the script's call `index` (0-based) and answers its opened text once shown. */
async function openCall(w: CodingWorld, index: number): Promise<string> {
	const item = `${STEP} [data-transcript-nested]:nth-child(${index + 1})`;
	// Its line drawn for good (the script's step done opening), so the click lands on it: the button only, as a running
	// call's icon beside it breathes and never settles.
	await w.page.browser.settled(`${item} button`);
	await w.page.browser.click(`${item} button`);
	// Opened for good: while its panel grows (its height's transition, from 0 in its first frame), the calls below it
	// move, and a click on the next one aimed before lands in this one's code (under load, ERNDL-1770).
	const panel = `document.querySelector('${item} [role="region"]')`;
	await w.page.browser.wait(
		`${panel}?.checkVisibility() === true && ${panel}.getAnimations().length === 0 && ${panel}.clientHeight === ${panel}.scrollHeight`,
	);
	return w.page.browser.evaluate<string>(`document.querySelector('${item} [role="region"]').textContent`);
}

describe("code mode's step in the steps view", { skip: BROWSER_SKIP }, () => {
	for (const [look, viewport] of [
		["desktop", DESKTOP],
		["phone", PHONE],
	] as const satisfies readonly (readonly [string, Viewport])[]) {
		it(`shows each call on one line by its tool's card, a failed one marked (${look})`, async () => {
			const { w } = await areaWorld(viewport);
			try {
				await script(w, "await tools.read({ path: 'server/config.json' })", "ok", CALLS);
				await openedScript(w);
				const shown = await shownCalls(w);
				assert.equal(shown.count, "4 calls, 1 failed", "the calls' count names the failed one");
				// The coding tools' and the test cards' words; the generic words for a tool without a card.
				assert.deepEqual(shown.lines, ["Read config.json", "Read secrets.json", "Opened it", "mystery"]);
				// How a call failed and how long it took (code mode lists a call's time), the hidden commas included.
				assert.deepEqual(shown.ends, [", 4ms", ", Failed", "", ""]);
				assert.ok(
					shown.heights.every((lines) => lines > 0.9 && lines < 1.1),
					`one line each: ${shown.heights.join(", ")}`,
				);
				const failed = await w.page.browser.evaluate<string | null>(
					`document.querySelector('${STEP} [data-transcript-nested]:nth-child(2)').dataset.status`,
				);
				assert.equal(failed, "failed");
				noErrors(w);
			} finally {
				await w.close();
			}
		});
	}

	it("opens a failed call to its error, a settled one to its path and what wasn't kept (desktop)", async () => {
		const { w } = await areaWorld(DESKTOP);
		try {
			await script(w, "await tools.read({ path: 'server/config.json' })", "ok", CALLS);
			await openedScript(w);
			const failed = await openCall(w, 1);
			assert.ok(failed.startsWith("Error"), failed);
			assert.ok(failed.includes("ENOENT: no such file or directory, open 'server/secrets.json'"), failed);
			const read = await openCall(w, 0);
			// read's card has no input (its path is its description): the path, then that its output went as it ended.
			assert.equal(read, "server/config.jsonThis call's output isn't kept after it ends.");
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	// Astra, round 1: a step's status coloured every icon below it, so a successful call of a failed script showed red.
	it("a successful call of a failed script keeps its own icon's colour (phone)", async () => {
		const { w } = await areaWorld(PHONE);
		try {
			await script(w, "// Inspect build inputs", "boom", LONG_FAILED, "failed");
			await openedScript(w);
			const colors = await w.page.browser.evaluate<readonly string[]>(`(() => {
				const step = document.querySelector('${STEP}');
				const icon = (item) => getComputedStyle(item.querySelector(":scope > h3 > [aria-hidden='true']")).color;
				return [step, ...step.querySelectorAll("[data-transcript-nested]")].map(icon);
			})()`);
			const [failedScript, good, bad] = colors;
			assert.equal(failedScript, bad, "the failed script and its failed call alike");
			assert.notEqual(good, bad, "the successful call not in the failure's colour");
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	// Astra, round 1: on a phone a long name cut the failure's word off with the ellipsis.
	it("a failed call's word stays in sight beside a long name (phone)", async () => {
		const { w } = await areaWorld(PHONE);
		try {
			await script(w, "// Inspect build inputs", "boom", LONG_FAILED, "failed");
			await openedScript(w);
			const shown = await w.page.browser.evaluate<{ end: number; right: number; text: string }>(`(() => {
				const item = document.querySelectorAll('${STEP} [data-transcript-nested]')[1];
				const end = item.querySelector("[data-step-failure]");
				return {
					end: end.getBoundingClientRect().right,
					right: item.querySelector("button").getBoundingClientRect().right,
					text: end.textContent,
				};
			})()`);
			assert.equal(shown.text, ", Failed");
			assert.ok(shown.end <= shown.right, `the word inside its line: ${shown.end} <= ${shown.right}`);
			assert.ok(
				await w.page.browser.evaluate<boolean>(
					`document.querySelectorAll('${STEP} [data-transcript-nested]')[1].querySelector("[data-step-failure]").checkVisibility({ visibilityProperty: true, opacityProperty: true })`,
				),
			);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	// Astra, round 1: Durable drops a call's streamed output as the call ends, while its script goes on.
	it("a read over while its script runs says its output isn't kept, never that it had none (desktop)", async () => {
		const { w } = await areaWorld(DESKTOP);
		try {
			const read = (step: "start" | "end") =>
				w.page.server.host.root(async (ctx) => {
					const writer = await ctx.get(TranscriptAnswer, { session: w.deployFix });
					await writer.nested({ call: "probe", tool: "read", args: READ_X, step }, ctx);
				}, context);
			await read("start");
			// Its icons breathe while it runs: nothing settles.
			await openScript(w);
			const item = `${STEP} [data-transcript-nested]`;
			const opened = `document.querySelector('${item} [role="region"]')?.textContent`;
			await w.page.browser.settled(`${item} button`);
			await w.page.browser.click(`${item} button`);
			await w.page.browser.wait(`${opened}?.includes("streamed bytes") === true`);
			await read("end");
			await w.page.browser.wait(`document.querySelector('${item}').dataset.status === "done"`);
			assert.equal(
				await w.page.browser.evaluate<string>(opened),
				"x.txtThis call's output isn't kept after it ends.",
			);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	// Astra, merge recheck: a waiting call was told its output had gone.
	it("a waiting call of a running script says it waits, not that its output is gone (desktop)", async () => {
		const { w } = await areaWorld(DESKTOP);
		try {
			await w.page.server.host.root(async (ctx) => {
				const writer = await ctx.get(TranscriptAnswer, { session: w.deployFix });
				await writer.nested({ call: "probe", tool: "read", args: READ_X, step: "wait" }, ctx);
			}, context);
			await openScript(w);
			assert.equal(await openCall(w, 0), "x.txtWaiting", "a waiting call says it waits");
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	// Astra, merge recheck: a script's write, edit and command opened to their path alone, and a command's exit was
	// "Failed".
	it("a script's write, edit and command open as calls of the run do; its failure and stop named at the line's end (desktop)", async () => {
		const { w } = await areaWorld(DESKTOP);
		try {
			await script(w, "// review", "ok", CODING_CALLS);
			await openedScript(w);
			const shown = await shownCalls(w);
			assert.deepEqual(shown.ends, ["", "", ", exit 42,  · 37ms", ", Cancelled,  · 12ms"]);
			const stopped = `document.querySelector('${STEP} [data-transcript-nested="mystery"] [data-step-failure]')`;
			assert.equal(await w.page.browser.evaluate<boolean>(`${stopped} === null`), true, "a stop is no failure");
			const write = await openCall(w, 0);
			assert.ok(write.includes("export const GREETING = 17;"), `a write's content: ${write}`);
			assert.ok(write.endsWith("This call's output isn't kept after it ends."), write);
			const edit = await openCall(w, 1);
			assert.ok(edit.includes("17") && edit.includes("42"), `an edit's changes: ${edit}`);
			const command = await openCall(w, 2);
			assert.ok(command.includes("exit 42"), `a command's terminal: ${command}`);
			assert.ok(command.includes("Command exited with code 42"), `its error: ${command}`);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	// Astra, merge recheck: a waiting call drawn by its card's part said no "Waiting".
	it("a waiting script command shows its terminal and that it waits (desktop)", async () => {
		const { w } = await areaWorld(DESKTOP);
		try {
			await w.page.server.host.root(async (ctx) => {
				const writer = await ctx.get(TranscriptAnswer, { session: w.deployFix });
				await writer.nested({ call: "probe", tool: "bash", args: '{"command":"pwd"}', step: "wait" }, ctx);
			}, context);
			await openScript(w);
			const opened = await openCall(w, 0);
			assert.ok(opened.includes("pwd"), `its terminal: ${opened}`);
			assert.ok(opened.endsWith("Waiting"), `a waiting call says it waits: ${opened}`);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	// Opus, merge recheck: a script's call drawn by its card's own part (`CallDetail`) was followed by the not-kept note.
	it("a script's call drawn by its card's own part says nothing after it (desktop)", async () => {
		const { w } = await areaWorld(DESKTOP);
		try {
			const plan = await makeNotes(w, "Plan");
			const to = { kind: "person", person: w.page.as.person, name: w.page.as.name } as const;
			for (const step of ["start", "settle"] as const)
				await w.page.server.host.root(async (ctx) => {
					const writer = await ctx.get(TranscriptAnswer, { session: w.deployFix });
					await writer.shown({ call: "s1", things: [plan], workspace: w.deployFix, to, step }, ctx);
				}, context);
			await openedScript(w);
			const item = `${STEP} [data-transcript-nested]`;
			await w.page.browser.click(`${item} button`);
			await w.page.browser.wait(`document.querySelector('${item} [role="region"] [data-things-shown]') !== null`);
			const opened = await w.page.browser.evaluate<string>(
				`document.querySelector('${item} [role="region"]').textContent`,
			);
			assert.ok(!opened.includes("isn't kept"), `nothing after a card's own part: ${opened}`);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	// Astra, merge recheck: a step drawn by its card's part (the script's own, here a restart's error) was followed by
	// "No output.".
	it("a script a restart cut shows its error once, nothing after it (desktop)", async () => {
		const { w } = await areaWorld(DESKTOP);
		try {
			await w.page.server.host.root(async (ctx) => {
				const writer = await ctx.get(TranscriptAnswer, { session: w.deployFix });
				const cut = [{ severity: "error", code: "interrupted", message: "A restart cut the call." }];
				await writer.call(
					{
						tool: "codemode",
						what: "",
						args: JSON.stringify({ code: "// inspect" }),
						result: "",
						isError: true,
						diagnostics: JSON.stringify(cut),
					},
					ctx,
				);
			}, context);
			await openedScript(w);
			const opened = await w.page.browser.evaluate<string>(
				`document.querySelector('${STEP} [role="region"]').textContent`,
			);
			assert.ok(opened.endsWith("OutputA restart cut the call."), `its error, nothing after it: ${opened}`);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("shows the script's output below its source, without code mode's header (desktop)", async () => {
		const { w } = await areaWorld(DESKTOP);
		try {
			// The result's text, "done": a word the source doesn't hold.
			await script(
				w,
				'text(["d", "o", "n", "e"].join(""))',
				"Script completed\nWall time 0.1 seconds\nOutput:\n\ndone",
				[],
			);
			await openedScript(w);
			const detail = `document.querySelector('${STEP} [data-transcript-script]').parentElement.textContent`;
			// The result is committed whole: once the opened step settled, its output is drawn.
			const text = await w.page.browser.evaluate<string>(detail);
			assert.ok(text.includes("done"), "the script's output shows below its source");
			assert.ok(!text.includes("Script completed") && !text.includes("Wall time"), text);
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});
