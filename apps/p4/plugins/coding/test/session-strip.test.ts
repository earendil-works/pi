// A session's area on a phone (`session-strip.tsx`, `area-moves.ts`; target §20 "The session frame", §21 "Back, reload,
// links"), from the side entries and cards of `test/plugins/coding-side` and notes made in Deploy fix, with the exact
// history moves of each step: no strip with Chat alone; a header toggle shows its entry full screen under the strip
// (Chat, then the entry with ×), a step, and Back returns to Chat; from one view to another is a replace, so Back from
// any view lands on Chat, and the transcript stayed mounted under the views; an entry's `go` replaces on a phone; the
// agent's open (no focus) adds its chip with a dot and switches nothing (no step), a tap shows it (a step) and the dot
// goes; × on the shown chip closes it in place and Chat shows; Things · N ends the strip while the session has a thing.
// Many views stay readable (each chip at least 88 px) in a row that scrolls between Chat and Things · N, both pinned,
// the shown chip scrolled into view as it changes, and a view opened unseen scrolled into view with its dot. Shots at
// 400 px, with 1, 3 and 8 open views. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { ThingId } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, PHONE, SHOTS } from "@earendil-works/p4/v1/testing";
import {
	address,
	areaWorld,
	gone,
	makeNotes,
	moved,
	NOTES,
	noErrors,
	sidePane,
	thingPane,
	visible,
	writeCall,
} from "../../../test/coding-area.ts";
import { at, historyMoves } from "../../../test/page-tools.ts";

/** The strip's chips, by pane id, in order. */
const CHIPS = `[...document.querySelectorAll("[data-coding-strip] [data-coding-chip]")].map((chip) => chip.dataset.codingChip)`;

/** The transcript's pane id. */
const CHAT = "transcript";

describe("a session's area on a phone", { skip: BROWSER_SKIP }, () => {
	it("shows an entry full screen under the strip from its toggle, a step, and Back returns to Chat", async () => {
		const { w, deployFix } = await areaWorld(PHONE);
		try {
			const { page } = w;
			await page.browser.wait(`document.querySelector("[data-coding-area] [data-composer]") !== null`);
			assert.equal(
				await page.browser.evaluate(`document.querySelector("[data-coding-strip]") === null`),
				true,
				"no strip with Chat alone",
			);
			let seen = (await historyMoves(page)).length;
			await page.browser.click(`[data-coding-side-toggle='${NOTES}']`);
			await at(page, address(deployFix, ["~side", NOTES]));
			await page.browser.wait(`document.querySelector("[data-side-entry='notes']") !== null`);
			seen = await moved(page, seen, ["pushState"], "the toggle shows the entry");
			assert.deepEqual(await page.browser.evaluate(CHIPS), [CHAT, sidePane(NOTES)]);
			assert.equal(await visible(page, "[data-coding-area] [data-composer]"), false, "the transcript hidden");
			await page.browser.screenshot(join(SHOTS, "session-strip-400-entry.png"));
			await page.browser.click("[data-side-go]");
			await at(page, address(deployFix, ["~side", NOTES, "start-next"]));
			await moved(page, seen, ["replaceState"], "an entry's go replaces on a phone");
			await page.browser.back();
			await at(page, address(deployFix));
			await page.browser.wait(`document.querySelector("[data-side-entry]") === null`);
			assert.equal(await visible(page, "[data-coding-area] [data-composer]"), true, "Chat shows");
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("replaces between two views, so Back from any view lands on Chat, the transcript kept mounted", async () => {
		const { w, deployFix } = await areaWorld(PHONE);
		try {
			const { page } = w;
			const plan = await makeNotes(w, "Plan");
			await writeCall(w, "thing_open", plan);
			await page.browser.click("[data-transcript-activity]");
			await page.browser.wait(`document.querySelector("[data-thing-open]") !== null`);
			await page.browser.evaluate(
				`document.querySelector("[data-coding-area] [data-composer]").dataset.kept = "yes"`,
			);
			let seen = (await historyMoves(page)).length;
			await page.browser.click(`[data-thing-open='${plan}']`);
			await at(page, address(deployFix, ["~thing", plan]));
			await page.browser.wait(`document.querySelector("[data-coding-view='${thingPane(plan)}']") !== null`);
			seen = await moved(page, seen, ["pushState"], "Chat to a view: a step");
			await page.browser.click(`[data-coding-side-toggle='${NOTES}']`);
			await at(page, address(deployFix, ["~side", NOTES]));
			seen = await moved(page, seen, ["replaceState"], "a view to another: a replace");
			await page.browser.click(`[data-coding-chip='${thingPane(plan)}'] button[role='tab']`);
			await at(page, address(deployFix, ["~thing", plan]));
			await moved(page, seen, ["replaceState"], "a chip from a view to another: a replace");
			await page.browser.screenshot(join(SHOTS, "session-strip-400-thing.png"));
			await page.browser.back();
			await at(page, address(deployFix));
			await page.browser.wait(
				`document.querySelector("[data-coding-area] [data-composer]")?.dataset.kept === "yes"`,
			);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("adds the agent's open as a chip with a dot, switching nothing; a tap shows it and the dot goes; × on it shows Chat in place", async () => {
		const { w, deployFix } = await areaWorld(PHONE);
		try {
			const { page } = w;
			const plan = await makeNotes(w, "Plan");
			await writeCall(w, "thing_open", plan);
			await page.browser.click("[data-transcript-activity]");
			await page.browser.wait(`document.querySelector("[data-thing-show]") !== null`);
			const before = await page.browser.history();
			await page.browser.click(`[data-thing-show='${plan}']`);
			await page.browser.wait(`document.querySelector("[data-coding-unseen='${thingPane(plan)}']") !== null`);
			assert.deepEqual(await page.browser.history(), before, "no history step");
			await at(page, address(deployFix));
			assert.equal(await visible(page, "[data-coding-area] [data-composer]"), true, "Chat still shows");
			await page.browser.wait(
				`document.querySelector("[data-coding-chip='${thingPane(plan)}']")?.textContent.startsWith("Plan")`,
			);
			await page.browser.screenshot(join(SHOTS, "session-strip-400-unseen.png"));
			let seen = (await historyMoves(page)).length;
			await page.browser.click(`[data-coding-chip='${thingPane(plan)}'] button[role='tab']`);
			await at(page, address(deployFix, ["~thing", plan]));
			await gone(page, `[data-coding-unseen='${thingPane(plan)}']`);
			seen = await moved(page, seen, ["pushState"], "a tap shows it");
			await page.browser.click(`[data-coding-chip-close='${thingPane(plan)}']`);
			await at(page, address(deployFix));
			// In place, and back onto the entry below it, which shows Chat already: no Back lands on Chat twice.
			await moved(page, seen, ["replaceState", "traverseTo"], "× closes it in place");
			await gone(page, `[data-coding-chip='${thingPane(plan)}']`);
			// The strip stays for Things · N, its last chip, while the session has a thing.
			assert.deepEqual(await page.browser.evaluate(CHIPS), [CHAT]);
			await page.browser.wait(`document.querySelector("[data-coding-strip] [data-coding-things]") !== null`);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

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
			for (const name of names) things.push(await makeNotes(w, name));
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
			await page.browser.click("[data-transcript-activity]");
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
