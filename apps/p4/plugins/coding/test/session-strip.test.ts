// A session's area on a phone (`session-strip.tsx`; target §20 "The session frame"), from documents made in Deploy fix and
// the cards of `test/plugins/coding-side`, in a browser: many views stay readable (each chip at least 88 px) in a row
// that scrolls between Chat and the "+" with Things · N, all pinned, the shown chip scrolled into view as it changes,
// and a view opened unseen scrolled into view with its dot; the transcript hidden by the stylesheet while a view shows,
// shown again with Chat. The strip's steps, chips and history moves on page stand-ins:
// `session-strip.stand-ins.test.tsx` (ERNDL-1768). Shots at 400 px, with 1, 3 and 8 open views. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { ThingId } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, PHONE, SHOTS } from "@earendil-works/p4/v1/testing";
import {
	address,
	areaWorld,
	makeDocument,
	noErrors,
	thingPane,
	visible,
	writeCall,
} from "../../../test/coding-area.ts";
import { at } from "../../../test/page-tools.ts";

/** The transcript's pane id. */
const CHAT = "transcript";

describe("a session's area on a phone", { skip: BROWSER_SKIP }, () => {
	it("keeps many views readable in a row that scrolls between Chat and Things · N, the shown chip and a new unseen one scrolled into view", async () => {
		const { w, deployFix } = await areaWorld(PHONE);
		try {
			const { page } = w;
			const things: ThingId[] = [];
			const names = [
				"Release checklist",
				"Plan",
				"Deploy notes",
				"Staging logs",
				"Ideas",
				"Migration steps",
				"Rollback plan",
				"Bugs",
				"Metrics",
			];
			for (const name of names) things.push(await makeDocument(w, name));
			for (const [at, thing] of things.slice(0, 8).entries()) {
				await page.open(address(deployFix, ["~thing", thing]));
				await page.browser.wait(
					`document.querySelector("[data-coding-chip='${thingPane(thing)}'][data-active]") !== null`,
				);
				await page.browser.settled("[data-coding-strip]");
				if (at === 0 || at === 2 || at === 7)
					await page.browser.screenshot(join(SHOTS, `session-strip-400-${at + 1}-open.png`));
			}
			const widths = await page.browser.evaluate<number[]>(
				`[...document.querySelectorAll("[data-coding-strip-views] [data-coding-chip]")].map((chip) => chip.getBoundingClientRect().width)`,
			);
			assert.equal(widths.length, 8);
			assert.ok(
				widths.every((width) => width >= 88),
				`chips keep their min width: ${widths.join(", ")}`,
			);
			assert.equal(await page.browser.evaluate(inView(thingPane(things[7]!))), true, "the shown chip is in view");
			assert.equal(await page.browser.evaluate(inView(CHAT)), true, "Chat pinned");
			assert.equal(await visible(page, "[data-coding-strip] [data-coding-things]"), true, "Things · N pinned");
			assert.equal(await visible(page, "[data-coding-strip] [data-coding-add]"), true, "the + pinned");
			assert.equal(await visible(page, "[data-coding-area] [data-composer]"), false, "the transcript hidden");
			// The shown view changes to the first one, out of sight at the row's start: its chip scrolls into view.
			await page.browser.evaluate(
				`history.pushState({ p4entry: crypto.randomUUID() }, "", ${JSON.stringify(address(deployFix, ["~thing", things[0]!]))})`,
			);
			await page.browser.wait(
				`document.querySelector("[data-coding-chip='${thingPane(things[0]!)}'][data-active]") !== null`,
			);
			await page.browser.wait(inView(thingPane(things[0]!)));
			// The agent opens a ninth unseen from Chat: its chip scrolls into view with its dot.
			await writeCall(w, "thing_open", things[8]!);
			await page.browser.click(`[data-coding-chip='${CHAT}'] button[role='tab']`);
			await at(page, address(deployFix));
			// Chat shows: the stylesheet shows the transcript again.
			await page.browser.wait(
				`document.querySelector("[data-coding-area] [data-composer]")?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`,
			);
			await page.browser.click(`[data-thing-show='${things[8]}']`);
			await page.browser.wait(`document.querySelector("[data-coding-unseen='${thingPane(things[8]!)}']") !== null`);
			await page.browser.wait(inView(thingPane(things[8]!)));
			await page.browser.settled("[data-coding-strip]");
			await page.browser.screenshot(join(SHOTS, "session-strip-400-9-unseen.png"));
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});

/** An expression: whether the chip of `pane` lies wholly inside the strip's visible box, past the views' fading edges. */
function inView(pane: string): string {
	return `(() => {
		const chip = document.querySelector("[data-coding-chip='${pane}']")?.getBoundingClientRect();
		const row = document.querySelector("[data-coding-strip]").getBoundingClientRect();
		return chip !== undefined && chip.left >= row.left - 1 && chip.right <= row.right + 1;
	})()`;
}
