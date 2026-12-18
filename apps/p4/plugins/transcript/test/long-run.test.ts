// A long run watched live on a phone (ERNDL-1850): steps in one turn, each thinking before its call, some writing a
// few words first, some calls with large outputs, the run ending in an answer, below a long conversation. The list
// holds no room at its end: while the run goes on and once it is over, no blank area stands below the last row (seen
// live: a screen-high one that stayed until a reload; then a quarter of the screen for the rest of every turn).

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	type Reference,
	type SessionId,
	sessionOf,
} from "@earendil-works/p4/v1";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { BROWSER_SKIP, ids, type PageWorld, PHONE, pageWorld } from "@earendil-works/p4/v1/testing";
import { TranscriptProbe } from "../../../test/plugins/transcript-probe/contract.ts";
import { frames } from "../../../test/transcript-page.ts";

const PROBE = fileURLToPath(new URL("../../../test/plugins/transcript-probe/", import.meta.url));

/** Step `step`'s thought, `lines` lines. */
const thought = (step: number, lines: number) =>
	Array.from({ length: lines }, (_, i) => `Step ${step}, line ${i}: the build output says the theme moved.`).join(
		"\n",
	);

/** A command's output of `lines` lines of `width` characters. */
const output = (lines: number, width: number) =>
	Array.from({ length: lines }, (_, i) => `${i}: ${"x".repeat(width)}`).join("\n");

/** The run's final answer: a few paragraphs. */
const ANSWER = Array.from(
	{ length: 6 },
	(_, i) => `Paragraph ${i}: the build failed because the theme moved, and two scripts still imported it.`,
).join("\n\n");

/**
 * Records, each frame the reader is at the end, the blank between the last row and the scroller's end
 * (`window.gaps`).
 */
const GAPS = `(() => {
	window.gaps = [];
	const frame = () => {
		requestAnimationFrame(frame);
		const s = document.querySelector("[data-transcript-scroller]");
		const last = s === null ? undefined : [...s.querySelectorAll("[data-row-key]")].at(-1);
		if (last === undefined || s.scrollHeight - s.clientHeight - s.scrollTop > 4) return;
		const top = s.getBoundingClientRect().top - s.scrollTop;
		window.gaps.push(Math.round(s.scrollHeight - (last.getBoundingClientRect().bottom - top)));
	};
	requestAnimationFrame(frame);
})()`;

/**
 * The list below its last row once the run is over: the blank between it and the scroller's end, the bottom spacer,
 * and whether at the end.
 */
type Below = { readonly gap: number; readonly spacer: number; readonly atEnd: boolean };

const BELOW = `(() => {
	const s = document.querySelector("[data-transcript-scroller]");
	const last = [...s.querySelectorAll("[data-row-key]")].at(-1);
	const top = s.getBoundingClientRect().top - s.scrollTop;
	return {
		gap: Math.round(s.scrollHeight - (last.getBoundingClientRect().bottom - top)),
		spacer: document.querySelector('[data-transcript-spacer="bottom"]').offsetHeight,
		atEnd: s.scrollHeight - s.clientHeight - s.scrollTop <= 4,
	};
})()`;

describe("a long run on a phone", { skip: BROWSER_SKIP }, () => {
	let w: PageWorld;
	let session: SessionId;
	const writer = <T>(fn: (probe: Reference<typeof TranscriptProbe>) => Promise<T>) =>
		w.page.server.host.root(async (ctx) => fn(await ctx.get(TranscriptProbe, { session })), context);
	before(async () => {
		w = await pageWorld({ plugins: [PROBE], viewport: PHONE, colorScheme: "light" });
		await w.page.browser.call("Page.addScriptToEvaluateOnNewDocument", { source: GAPS });
	});
	after(async () => {
		if (w === undefined) return;
		try {
			assert.deepEqual(w.page.browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	/** The page's person, as the probe's inputs name it. */
	const reader = () => ({ kind: "person" as const, person: w.page.as.person, name: w.page.as.name });

	/** Opens a new session `name` of `count` entries and a message: the reader at its end, its earlier rows unseen. */
	async function open(name: string, count: number): Promise<void> {
		session = sessionOf(
			await w.store((store, ctx) =>
				store.makeWorkspace(
					{
						kind: SessionWorkspace.name,
						workspace: w.team,
						name,
						input: {},
						by: { kind: "plugin", plugin: ids.plugin("test.maker") },
					},
					ctx,
				),
			),
		);
		await writer((probe) => probe.seed({ from: reader(), count }, context));
		await writer((probe) => probe.say({ from: reader(), text: "fix the build" }, context));
		await w.page.open(`/probe?session=${session}`);
		await w.shows("[data-transcript-scroller] [data-row-key]");
	}

	/** A step of the run, as Durable writes it: its answer streams (`thinking`, then `text`), is committed with its call, and the call's `result` comes. */
	async function step(at: EpochMs, thinking: string, text: string, result: string): Promise<void> {
		await writer((probe) =>
			probe.stream({ text, thinking, deltas: 4, every: 30, commit: false, startedAt: at }, context),
		);
		const call = await writer((probe) =>
			probe.slot(
				{ tool: "bash", what: "make", status: "running", output: "", thinking, text, startedAt: at },
				context,
			),
		);
		await frames(w.page.browser, 2);
		await writer((probe) => probe.settle({ toolCall: call, result, goesOn: true }, context));
		await frames(w.page.browser, 2);
	}

	/** Waits until the run is over for the reader (its answer written in); what lies below. */
	async function over(): Promise<Below> {
		await w.page.browser.wait(`document.body.textContent.includes("Paragraph 5")`);
		await w.page.browser.wait(`document.querySelector("[data-revealing]") === null`);
		await frames(w.page.browser, 4);
		return w.page.browser.evaluate<Below>(BELOW);
	}

	/** Asserts no blank below the last row: no spacer, the scroller ending at the row (its padding aside). */
	function noBlank(below: Below): void {
		assert.ok(below.gap <= 8 && below.spacer === 0, `blank below the last row: ${JSON.stringify(below)}`);
		assert.equal(below.atEnd, true);
	}

	/** Asserts no frame at the end showed blank below the last row since the gaps were last cleared. */
	async function neverBlank(): Promise<void> {
		const gaps = await w.page.browser.evaluate<number[]>("window.gaps");
		assert.ok(gaps.length > 0, "frames at the end were recorded");
		assert.ok(Math.max(...gaps) <= 8, `blank below the last row in some frame: ${Math.max(...gaps)} px`);
	}

	// The rows above the viewport were never drawn: estimated. The steps' rows measured meanwhile teach the estimator,
	// whose next layout estimates those rows anew; the thought below the run's line grows and shrinks.
	it("shows no blank below the last row during a long run, nor once it is over", async () => {
		await open("Long run", 300);
		await w.page.browser.evaluate("(window.gaps = [], true)");
		const outputs = new Map([
			[3, output(400, 40)],
			[7, output(2, 10_000)],
		]);
		for (let n = 0; n < 15; n++) {
			const text = n % 2 === 0 ? `Step ${n}: ${"I will look at the build script next. ".repeat(1 + (n % 3))}` : "";
			await step(ids.epochMs(Date.now()), thought(n, n % 4 === 0 ? 12 : 3), text, outputs.get(n) ?? output(5, 30));
		}
		await writer((probe) => probe.stream({ text: ANSWER, deltas: 10, every: 30 }, context));
		const below = await over();
		await neverBlank();
		noBlank(below);
	});

	// The shapes of the run seen live: forty steps, words before every third; a call whose result shows in place running
	// beside the steps for a while (as a subagent's does), then done; the run ending in a script that made calls.
	it("leaves no blank area after a run with a call shown in place beside it and a script at its end", async () => {
		await open("Shapes", 300);
		let beside: string | undefined;
		for (let n = 0; n < 40; n++) {
			if (n === 10)
				beside = await writer((probe) =>
					probe.slot({ tool: "probe_tool", what: "in place", status: "running", output: "working" }, context),
				);
			if (n === 16 && beside !== undefined) {
				const call = beside;
				await writer((probe) => probe.settle({ toolCall: call, result: output(3, 20), goesOn: true }, context));
			}
			const text = n % 3 === 0 ? `Step ${n}: ${"Next the theme import. ".repeat(1 + (n % 4))}` : "";
			await step(ids.epochMs(Date.now()), thought(n, n % 5 === 0 ? 12 : 2), text, output(n % 7 === 0 ? 400 : 5, 30));
		}
		await writer((probe) =>
			probe.script(
				{
					code: "// Checks the build.\nawait tools.bash({ command: 'make' });",
					calls: [
						{ name: "bash", args: "make", status: "ok" },
						{ name: "read", args: "build.log", status: "ok" },
					],
				},
				context,
			),
		);
		await writer((probe) => probe.stream({ text: ANSWER, deltas: 10, every: 30 }, context));
		noBlank(await over());
	});

	// Seen live: a subagent's run with a steer queued showed the steer at the top and the rest of the screen blank. A call's
	// output shown in place while it ran (a screen and more) folded to a few lines, and the end held that room.
	it("shows no blank below the last row when a call's output shown in place folds", async () => {
		await open("Folded", 60);
		const beside = await writer((probe) =>
			probe.slot({ tool: "probe_tool", what: "in place", status: "running", output: output(60, 40) }, context),
		);
		await frames(w.page.browser, 4);
		await w.page.browser.evaluate("(window.gaps = [], true)");
		for (let n = 0; n < 6; n++) {
			if (n === 2)
				await writer((probe) => probe.queue({ text: "Also check the scripts.", from: reader() }, context));
			await step(ids.epochMs(Date.now()), thought(n, 2), "", output(5, 30));
		}
		await writer((probe) => probe.settle({ toolCall: beside, result: output(3, 20), goesOn: true }, context));
		await frames(w.page.browser, 6);
		await neverBlank();
	});
});
