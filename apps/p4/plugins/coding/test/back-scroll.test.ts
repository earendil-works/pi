// Back keeps a screen's scroll position in the coding app, at both widths (the chrome's scrollers per history entry,
// `plugins/chrome/scrollers.ts`): the screens scroll in the app's own panes, not the main area, and the screen Back
// returns to is drawn anew. Global Settings scrolled, then its Plugins row, then Back: Settings shows where it was left
// from its first frame on, by `history.back()` and by the browser's Back. A session's transcript scrolled up, then the
// session's ⚙, then Back: the transcript is where the reader left it from its first frame on and stays there (it no
// longer snaps to its end); a transcript left at its end is at its end again, with what arrived meanwhile.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import type { InputAuthor } from "@earendil-works/p4/v1/harness";
import { BROWSER_SKIP, type Browser, DESKTOP, PHONE, type Viewport } from "@earendil-works/p4/v1/testing";
import { type CodingWorld, codingWorld } from "../../../test/coding-world.ts";
import { pathTo } from "../../../test/page-tools.ts";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";
import { frames, leaveTheEnd, rest } from "../../../test/transcript-page.ts";

const ANSWER = "test/plugins/transcript-answer";

/** Global Settings' scroller in the main area, its Plugins row; a session's transcript scroller and its ⚙. */
const SETTINGS = "[data-coding-hosted-settings]";
const PLUGINS_ROW = "[data-chrome-plugins-row]";
const TRANSCRIPT = "[data-transcript-scroller]";
const SESSION_GEAR = '[data-coding-settings-gear="off"]';

/** One frame's look at the scroller: its position (null: not drawn), whether it is the node first drawn. */
type Sample = readonly [top: number | null, same: boolean];

/**
 * Starts sampling `selector`'s scroll position at every frame for a second once the page's current entry changes
 * (the traversal); `SAMPLES` reads them once done.
 */
const sampleAfterStep = (selector: string) => `void (() => {
	window.__samples = undefined;
	navigation.addEventListener("currententrychange", () => {
		const samples = [];
		let first;
		const start = performance.now();
		const frame = () => {
			const element = document.querySelector(${JSON.stringify(selector)});
			if (element !== null && first === undefined) first = element;
			samples.push([element === null ? null : element.scrollTop, element === null || element === first]);
			if (performance.now() - start < 1000) requestAnimationFrame(frame);
			else window.__samples = samples;
		};
		frame();
	}, { once: true });
})()`;

/** The samples, once the second is over. */
const SAMPLES = "window.__samples";

/** Scrolls `selector` to `top` by script, no press; where it is three frames later. */
async function scrollTo(browser: Browser, selector: string, top: number): Promise<number> {
	await browser.evaluate(`void (document.querySelector(${JSON.stringify(selector)}).scrollTop = ${top})`);
	await frames(browser, 3);
	return browser.evaluate<number>(`document.querySelector(${JSON.stringify(selector)}).scrollTop`);
}

/** Goes Back the way `how` says, and answers the frames' samples of `selector` after it. */
async function back(browser: Browser, selector: string, how: "history.back" | "browser"): Promise<readonly Sample[]> {
	await browser.evaluate(sampleAfterStep(selector));
	if (how === "history.back") await browser.evaluate("void history.back()");
	else await browser.back();
	await browser.wait(`${SAMPLES} !== undefined`);
	return browser.evaluate<Sample[]>(SAMPLES);
}

/** Asserts the scroller showed at `top` in every frame it was drawn in, as one node, and was drawn. */
function heldAt(samples: readonly Sample[], top: number): void {
	const drawn = samples.filter(([at]) => at !== null);
	assert.ok(drawn.length > 0, "the scroller is drawn after Back");
	assert.deepEqual(
		drawn.filter(([at, same]) => Math.abs(at! - top) > 1 || !same),
		[],
		`at ${top} in every frame, one node`,
	);
}

/** A page expression: whether `selector` matches a drawn element. */
const drawn = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) !== null`;

/** Writes `count` questions with long answers into Deploy fix's main conversation. */
async function converse(w: CodingWorld, count: number, from = 0): Promise<void> {
	await w.page.server.host.root(async (ctx) => {
		const writer = await ctx.get(TranscriptAnswer, { session: w.deployFix });
		const anna: InputAuthor = { kind: "person", person: w.page.as.person, name: "Anna" };
		for (let at = from; at < from + count; at++) {
			await writer.input({ text: `Question ${at}`, author: anna }, ctx);
			await writer.answer({ text: `Answer ${at}.\n\n${"Some words of the answer. ".repeat(30)}` }, ctx);
		}
	}, context);
}

describe("Back keeps a screen's scroll position in the coding app", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [PHONE, DESKTOP] as const satisfies readonly Viewport[])
		for (const how of ["history.back", "browser"] as const)
			it(`global Settings, Plugins, Back (${how}, ${viewport.phone ? "phone" : "desktop"})`, async () => {
				const w = await codingWorld({ ...viewport, height: 400 });
				try {
					const { browser } = w.page;
					await w.page.open("/-/~settings?app=pi.coding.app");
					await browser.wait(drawn(PLUGINS_ROW));
					await browser.wait(
						`(() => { const s = document.querySelector("${SETTINGS}"); return s.scrollHeight - s.clientHeight > 300; })()`,
					);
					const top = await scrollTo(browser, SETTINGS, 200);
					assert.equal(top, 200);
					// Pressed by script: a driven click would scroll the row into view first.
					await browser.evaluate(`document.querySelector("${PLUGINS_ROW}").click()`);
					await browser.wait(`!(${drawn(PLUGINS_ROW)})`);
					heldAt(await back(browser, SETTINGS, how), top);
					assert.deepEqual(browser.errors, []);
				} finally {
					await w.close();
				}
			});

	for (const viewport of [PHONE, DESKTOP] as const satisfies readonly Viewport[])
		it(`a session's transcript scrolled up, its ⚙, Back (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const w = await codingWorld(viewport, "light", "owner", [ANSWER]);
			try {
				const { browser } = w.page;
				await w.page.open(pathTo([w.pi, w.p3, w.deployFix], "?app=pi.coding.app"));
				await browser.wait(drawn("[data-composer]"));
				await converse(w, 20);
				await browser.wait(`document.querySelectorAll("[data-transcript-answer]").length > 2`);
				await leaveTheEnd(browser);
				const top = await scrollTo(browser, TRANSCRIPT, 600);
				assert.equal(top, 600);
				await browser.click(SESSION_GEAR);
				await browser.wait(`!(${drawn(TRANSCRIPT)})`);
				heldAt(await back(browser, TRANSCRIPT, "history.back"), top);
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});

	for (const viewport of [PHONE, DESKTOP] as const satisfies readonly Viewport[])
		it(`a transcript left at its end is at its new end after Back (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const w = await codingWorld(viewport, "light", "owner", [ANSWER]);
			try {
				const { browser } = w.page;
				await w.page.open(pathTo([w.pi, w.p3, w.deployFix], "?app=pi.coding.app"));
				await browser.wait(drawn("[data-composer]"));
				await converse(w, 10);
				await browser.wait(`document.querySelectorAll("[data-transcript-answer]").length > 2`);
				await rest(browser);
				await browser.click(SESSION_GEAR);
				await browser.wait(`!(${drawn(TRANSCRIPT)})`);
				await converse(w, 3, 10);
				await browser.evaluate("void history.back()");
				await browser.wait(
					`[...document.querySelectorAll("[data-transcript-answer]")].some((e) => e.textContent.includes("Answer 12."))`,
				);
				await browser.wait(
					`(() => { const s = document.querySelector("${TRANSCRIPT}"); return s.scrollHeight - s.clientHeight - s.scrollTop <= 4; })()`,
				);
				await rest(browser);
				assert.equal(
					await browser.evaluate(`document.querySelector("[data-transcript-to-end][data-shown]") === null`),
					true,
					"following the end, no to-end button",
				);
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});
});
