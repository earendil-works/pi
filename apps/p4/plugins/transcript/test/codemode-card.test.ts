// Code mode's card (ERNDL-1278 test 5): "Ran a script", "Running a script" while it runs, and its summary counting
// the scripts; its step in the steps view of the coding app's session area, opened: the script, its detail (the calls'
// count and failures, each nested call by its own tool's card, `test/plugins/coding-side`'s, or the generic words for a
// tool without one) and the script's output.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, ids } from "@earendil-works/p4/v1/testing";
import { areaWorld, noErrors } from "../../../test/coding-area.ts";
import type { CodingWorld } from "../../../test/coding-world.ts";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";
import { codemodeWords } from "../codemode-card.ts";
import type { CardCall } from "../contract.web.ts";

/** A script's call as the card's words get it. */
const CALL: CardCall = {
	name: "codemode",
	args: { kind: "object", value: { code: "1" } },
	status: "done",
	session: ids.session("s"),
};

describe("code mode's card", () => {
	it("says it ran a script, is running one, and counts them", () => {
		assert.equal(codemodeWords.describe!(CALL).label.verb.key, "ranScript");
		assert.equal(codemodeWords.running!({ ...CALL, status: "running" }).verb.key, "runningScript");
		const summary = codemodeWords.summary!(3);
		assert.deepEqual([summary.message.key, summary.message.params, summary.count], ["ranScripts", [3], 3]);
	});
});

/** A script's nested call as code mode's result lists it: its tool, its arguments' text, how it ended. */
type Listed = { readonly name: string; readonly args: string; readonly status: "ok" | "error" | "cancelled" };

/** Writes a code mode call running `code`, its result `output` listing `calls`, into Deploy fix's conversation. */
function script(w: CodingWorld, code: string, output: string, calls: readonly Listed[]): Promise<void> {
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
			},
			ctx,
		);
	}, context);
}

/** Opens the script's step in the steps view from its run's line, its detail drawn. */
async function openedScript(w: CodingWorld): Promise<void> {
	const step = '[data-transcript-steps] [data-transcript-step="codemode"]';
	await w.page.browser.click("[data-transcript-activity]");
	await w.page.browser.click(`${step} button`);
	await w.page.browser.wait(`document.querySelector('${step} [data-transcript-script]') !== null`);
}

describe("code mode's step in the steps view", { skip: BROWSER_SKIP }, () => {
	it("shows the script, the calls' count and failures, and each nested call by its tool's card (desktop)", async () => {
		const { w } = await areaWorld(DESKTOP);
		try {
			await script(w, "await tools.side_open({ what: 'it' })", "ok", [
				{ name: "side_open", args: '{"what":"it"}', status: "ok" },
				{ name: "mystery", args: "{}", status: "error" },
			]);
			await openedScript(w);
			const shown = await w.page.browser.evaluate<{ calls: string; step: string; nested: string[] }>(`(() => {
				const step = document.querySelector('[data-transcript-steps] [data-transcript-step="codemode"]');
				return {
					calls: step.querySelector("[data-transcript-script-calls]").textContent,
					step: step.textContent,
					nested: [...step.querySelectorAll("[data-transcript-nested]")].map((e) => e.textContent),
				};
			})()`);
			assert.equal(shown.calls, "2 calls, 1 failed");
			assert.ok(shown.step.includes("tools.side_open"), "the script, its input");
			// A short call's arguments, kept whole by code mode, reach its card: "Opened it".
			assert.deepEqual(shown.nested, ["Opened it", "mystery"]);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("shows the script's output below its source (desktop)", async () => {
		const { w } = await areaWorld(DESKTOP);
		try {
			// The result's text, "done": a word the source doesn't hold.
			await script(w, 'text(["d", "o", "n", "e"].join(""))', "done", []);
			await openedScript(w);
			await w.page.browser.wait(
				`document.querySelector('[data-transcript-steps] [data-transcript-step="codemode"] [data-transcript-script]').textContent.includes("done")`,
			);
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});
