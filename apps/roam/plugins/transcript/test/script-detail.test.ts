// Code mode's step in the steps view of the coding app's session area (`script-detail.tsx`), opened, what only a
// browser shows: each call on one line, measured, at both widths; a failed call's word in sight beside a long name; a
// successful call of a failed script in its own icon's colour. What the step draws and opens to (the count, each call's
// words and end, its opened parts, the script's output) is in a component test: `plugins/coding/test/script-detail.test.tsx`
// (ERNDL-1768).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { areaWorld, noErrors } from "../../../test/coding-area.ts";
import type { CodingWorld } from "../../../test/coding-world.ts";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";

/** A script's nested call as code mode's result lists it: its tool, its arguments' text, how it ended, its time. */
type Listed = {
	readonly name: string;
	readonly args: string;
	readonly status: "ok" | "error";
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
	await w.page.browser.click("[data-transcript-activity]");
	await w.page.browser.click(`${STEP} button`);
	await w.page.browser.wait(`document.querySelector('${STEP} [data-transcript-script]') !== null`);
	await w.page.browser.settled(STEP);
}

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

/** The height of each call's words in lines. */
function heights(w: CodingWorld): Promise<readonly number[]> {
	return w.page.browser.evaluate<readonly number[]>(`[...document.querySelectorAll('${STEP} [data-transcript-nested]')]
		.map((item) => item.querySelector("button > span > span:first-child"))
		.map((title) => title.getBoundingClientRect().height / parseFloat(getComputedStyle(title).lineHeight))`);
}

describe("code mode's step in the steps view", { skip: BROWSER_SKIP }, () => {
	for (const [look, viewport] of [
		["desktop", DESKTOP],
		["phone", PHONE],
	] as const satisfies readonly (readonly [string, Viewport])[]) {
		it(`shows each call on one line (${look})`, async () => {
			const { w } = await areaWorld(viewport);
			try {
				await script(w, "await tools.read({ path: 'server/config.json' })", "ok", CALLS);
				await openedScript(w);
				const lines = await heights(w);
				assert.equal(lines.length, 4, "the script's four calls");
				assert.ok(
					lines.every((each) => each > 0.9 && each < 1.1),
					`one line each: ${lines.join(", ")}`,
				);
				noErrors(w);
			} finally {
				await w.close();
			}
		});
	}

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
});
