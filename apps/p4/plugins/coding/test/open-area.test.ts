// The agents' `open` in the session's area (ERNDL-1314), at the phone's width (400 px) and a desktop's (1300 px): a
// script's `open` for the reader, written as Durable writes it step by step (`test/plugins/transcript-answer`), opens
// the notebook in the area the moment it ends, without the focus: no history call, the address unchanged; on a phone
// its chip with the unseen dot, Chat still shown; on a desktop its pane beside the transcript (shown at once, so no
// dot); the card's Open then focuses it (`~thing/<thing>` in the address, a step); Things · N's row tap opens a
// thing as a view too, focused, its ⋯ the row's one sheet. Shots of each, looked at.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type ThingId } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, PHONE, SHOTS, type Viewport } from "@earendil-works/p4/v1/testing";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";
import { historyMoves } from "../../things/test/test-app-page.ts";
import { areaWorld, makeNotes, noErrors, settledArea, thingPane } from "./area-world.ts";
import type { CodingWorld } from "./world.ts";

/** The looks: a phone's width and a desktop's. */
const LOOKS: readonly { readonly name: string; readonly viewport: Viewport; readonly phone: boolean }[] = [
	{ name: "400", viewport: PHONE, phone: true },
	{ name: "1300", viewport: DESKTOP, phone: false },
];

/** Writes step `step` of script `call`'s `open` of `thing` for the page's person into Deploy fix. */
function shown(w: CodingWorld, call: string, thing: ThingId, step: "start" | "end" | "settle"): Promise<unknown> {
	const to = { kind: "person", person: w.page.as.person, name: w.page.as.name } as const;
	return w.page.server.host.root(
		async (ctx) =>
			(await ctx.get(TranscriptAnswer, { session: w.deployFix })).shown(
				{ call, thing, workspace: w.deployFix, to, step },
				ctx,
			),
		context,
	);
}

/** The page's address now: its path and query. */
const address = (w: CodingWorld) => w.page.browser.evaluate<string>("location.pathname + location.search");

for (const { name, viewport, phone } of LOOKS) {
	describe(`the agents' open in the session's area at ${name} px`, { skip: BROWSER_SKIP }, () => {
		it("opens the thing unfocused when the call ends, then Open focuses it", async () => {
			const { w } = await areaWorld(viewport);
			try {
				const { browser } = w.page;
				const plan = await makeNotes(w, "Plan");
				const pane = thingPane(plan);
				await browser.wait(`document.querySelector("[data-transcript]") !== null`);
				await shown(w, "s1", plan, "start");
				// Seen running first: the live row (an `open` arrives only for a call the transcript saw running).
				await browser.wait(`document.querySelector("[data-transcript-shown]") !== null`);
				const before = await address(w);
				const moves = (await historyMoves(w.page)).length;
				await shown(w, "s1", plan, "end");
				// A phone: a chip with its dot (Chat stays shown); a desktop: its pane beside the transcript, shown at once
				// (so seen: no dot), the focus staying on the transcript.
				const tab = phone ? `[data-coding-chip='${pane}'] [data-coding-unseen='${pane}']` : `[data-pane='${pane}']`;
				await browser.wait(`document.querySelector(${JSON.stringify(tab)}) !== null`);
				// No focus taken: the address and the history as they were, the transcript still shown.
				assert.deepEqual([await address(w), (await historyMoves(w.page)).length], [before, moves]);
				if (phone)
					assert.equal(
						await browser.evaluate(
							`document.querySelector("[data-coding-chip='transcript'][data-active]") !== null`,
						),
						true,
					);
				await shown(w, "s1", plan, "settle");
				await settledArea(w.page);
				await browser.screenshot(join(SHOTS, `open-auto-${name}.png`));
				await browser.click(`[data-things-shown='${plan}'] [data-things-shown-open]`);
				await browser.wait(`location.pathname.includes(${JSON.stringify(`~thing/${plan}`)})`);
				await browser.wait(`document.querySelector("[data-coding-view='${pane}']") !== null`);
				assert.equal((await historyMoves(w.page)).slice(moves).includes("pushState"), true, "Open is a step");
				if (phone) await browser.wait(`document.querySelector("[data-coding-unseen='${pane}']") === null`);
				await settledArea(w.page);
				await browser.screenshot(join(SHOTS, `open-focused-${name}.png`));
				noErrors(w);
			} finally {
				await w.close();
			}
		});

		it("opens a thing from Things · N as a view, focused", async () => {
			const { w } = await areaWorld(viewport);
			try {
				const { browser } = w.page;
				const plan = await makeNotes(w, "Plan");
				await browser.wait(`document.querySelector("[data-coding-things]") !== null`);
				await browser.click("[data-coding-things]");
				await browser.wait(
					`document.querySelector("[data-coding-things-list] [data-things-row='${plan}']") !== null`,
				);
				await browser.settled("[data-coding-things-popup], [data-coding-things-list]");
				await browser.screenshot(join(SHOTS, `open-things-list-${name}.png`));
				// The row's tap opens the thing in the area.
				await browser.click(`[data-coding-things-list] [data-things-row='${plan}']`);
				await browser.wait(`location.pathname.includes(${JSON.stringify(`~thing/${plan}`)})`);
				await browser.wait(`document.querySelector("[data-coding-view='${thingPane(plan)}']") !== null`);
				await settledArea(w.page);
				await browser.screenshot(join(SHOTS, `open-things-view-${name}.png`));
				// The row's ⋯ opens its one sheet (Settings' Here's).
				await browser.click("[data-coding-things]");
				await browser.wait(`document.querySelector("[data-things-row-more='${plan}']") !== null`);
				await browser.settled("[data-coding-things-popup], [data-coding-things-list]");
				await browser.click(`[data-things-row-more='${plan}']`);
				await browser.wait(`document.querySelector("[data-things-thing-sheet='${plan}']") !== null`);
				await browser.settled(`[data-things-thing-sheet='${plan}']`);
				await browser.screenshot(join(SHOTS, `open-things-more-${name}.png`));
				noErrors(w);
			} finally {
				await w.close();
			}
		});
	});
}
