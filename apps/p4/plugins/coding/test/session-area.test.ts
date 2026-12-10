// A session's area in the coding app on a desktop (`area-moves.ts`, `session-area.tsx`; target §20 "The session
// frame", §21 "Back, reload, links"), from the side entries and cards of `test/plugins/coding-side` and notes made in
// Deploy fix, with the exact history moves of each step: the transcript alone at first (one pane, no band of tabs); a header
// toggle opens its entry split off to the transcript's right at 60/40, pressed while open (a push), the entry's `go`
// pushes and its `replace` replaces, its × closes in place (the transcript whole again) and Back reopens it; a thing
// opens with the focus (`~thing/<thing>`, a push) shown where it lives, a second as a tab in that pane, a drag of it to
// the pane's edge splits it off and the next open goes where it landed; the agent's open (no focus) moves no history
// and keeps the address, its tab active in a pane not focused, inactive with its dot in the focused one until shown;
// closing the last view gives the transcript the whole area; a reload keeps the layout and the focused view; a session
// met archived drops its stored area; a part the registry doesn't have and `~thing` where no session is focused fall
// back in place. Shots at 1300 px. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, SHOTS } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { at, historyMoves } from "../../things/test/test-app-page.ts";
import { areaGridKey } from "../area-grid.ts";
import {
	address,
	areaWorld,
	GONE,
	GONE_PLUGIN,
	gone,
	goneWorld,
	groups,
	makeNotes,
	moved,
	NOTES,
	noErrors,
	settledArea,
	sidePane,
	thingPane,
	visible,
	writeCall,
} from "./area-world.ts";

/** The shares of the area's splits, in document order, as the grid writes them. */
const SHARES = `[...document.querySelectorAll("[data-coding-area] [data-share]")].map((cell) => cell.dataset.share)`;

/** An expression: whether the pane `pane` is the active one of its group (its view drawn). */
function drawn(pane: string): string {
	return `document.querySelector("[data-coding-area] [data-pane='${pane}'] [data-coding-view]") !== null`;
}

/** An expression: whether session `session`'s stored area is in this browser's storage. */
function storedArea(session: SessionId): string {
	return `Object.keys(localStorage).some((key) => key.endsWith(${JSON.stringify(`:${areaGridKey(session, null)}`)}))`;
}

describe("a session's area on a desktop", { skip: BROWSER_SKIP }, () => {
	it("opens an entry from its toggle beside the transcript at 60/40, steps through its pieces, closes in place, and Back reopens it", async () => {
		const { w, deployFix } = await areaWorld(DESKTOP);
		try {
			const { page } = w;
			await page.browser.wait(`document.querySelector("[data-coding-area] [data-composer]") !== null`);
			assert.equal(await groups(page), 1, "the transcript alone");
			assert.equal(
				await page.browser.evaluate(`document.querySelector("[data-coding-area] [data-pane-solo]") === null`),
				true,
				"no band for the transcript alone",
			);
			await page.browser.screenshot(join(SHOTS, "session-area-1300-alone.png"));
			let seen = (await historyMoves(page)).length;
			await page.browser.click(`[data-coding-side-toggle='${NOTES}']`);
			await at(page, address(deployFix, ["~side", NOTES]));
			await page.browser.wait(
				`document.querySelector("[data-side-entry='notes'][data-side-page='start']") !== null`,
			);
			seen = await moved(page, seen, ["pushState"], "the toggle opens the entry");
			assert.equal(await groups(page), 2, "split off");
			assert.deepEqual(await page.browser.evaluate(SHARES), ["0.600", "0.400"], "the transcript keeps 60 %");
			assert.equal(
				await page.browser.evaluate(
					`document.querySelector("[data-coding-side-toggle='${NOTES}']").getAttribute("aria-pressed")`,
				),
				"true",
			);
			assert.equal(
				await visible(page, `[data-coding-area] [data-pane-solo='${sidePane(NOTES)}']`),
				true,
				"its one tab",
			);
			await settledArea(page);
			await page.browser.click("[data-side-go]");
			await at(page, address(deployFix, ["~side", NOTES, "start-next"]));
			seen = await moved(page, seen, ["pushState"], "an entry's go");
			await settledArea(page);
			await page.browser.click("[data-side-replace]");
			await at(page, address(deployFix, ["~side", NOTES, "start-next-again"]));
			seen = await moved(page, seen, ["replaceState"], "an entry's replace");
			await settledArea(page);
			await page.browser.click(`[data-coding-area] [data-pane-close='${sidePane(NOTES)}']`);
			await at(page, address(deployFix));
			await gone(page, "[data-side-entry]");
			seen = await moved(page, seen, ["replaceState"], "closing the entry");
			assert.equal(await groups(page), 1, "the transcript whole again");
			await page.browser.back();
			await at(page, address(deployFix, ["~side", NOTES]));
			await page.browser.wait(`document.querySelector("[data-side-page='start']") !== null`);
			// Its toggle, pressed while it is open, closes it in place.
			await page.browser.click(`[data-coding-side-toggle='${NOTES}']`);
			await at(page, address(deployFix));
			// In place, and back onto the entry below it, which shows the transcript already.
			await moved(page, seen, ["replaceState", "traverseTo"], "the toggle closes");
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("opens things with the focus beside the transcript, then as tabs there; a drag splits one off and the next goes where it landed", async () => {
		const { w, deployFix } = await areaWorld(DESKTOP);
		try {
			const { page } = w;
			const [plan, notes, ideas] = [
				await makeNotes(w, "Plan"),
				await makeNotes(w, "Deploy notes"),
				await makeNotes(w, "Ideas"),
			];
			for (const thing of [plan, notes, ideas]) await writeCall(w, "thing_open", thing);
			await page.browser.click("[data-transcript-activity]");
			await page.browser.wait(`document.querySelectorAll("[data-thing-open]").length === 3`);
			let seen = (await historyMoves(page)).length;
			await page.browser.click(`[data-thing-open='${plan}']`);
			await at(page, address(deployFix, ["~thing", plan]));
			seen = await moved(page, seen, ["pushState"], "a thing opened with the focus");
			await page.browser.wait(drawn(thingPane(plan)));
			await page.browser.wait(
				`document.querySelector("[data-coding-area] [data-pane-tab='${thingPane(plan)}']")?.textContent === "Plan"`,
			);
			await page.browser.click(`[data-thing-open='${notes}']`);
			await at(page, address(deployFix, ["~thing", notes]));
			assert.equal(await groups(page), 2, "a tab beside the first");
			assert.equal(
				await page.browser.evaluate(
					`document.querySelectorAll("[data-coding-area] [data-pane-tabs]:not([data-pane-solo]) [role='tab']").length`,
				),
				2,
				"two tabs in one group",
			);
			await page.browser.screenshot(join(SHOTS, "session-area-1300-tabs.png"));
			await settledArea(page);
			const body = await page.browser.box(`[data-coding-area] [data-pane='${thingPane(notes)}']`);
			const before = await page.browser.history();
			await page.browser.drag(
				`[data-coding-area] [data-pane-tab='${thingPane(notes)}'] [role='tab']`,
				body.x + body.width / 2,
				body.y + body.height - 4,
			);
			await page.browser.wait(`document.querySelectorAll("[data-coding-area] [data-pane-group]").length === 3`);
			assert.deepEqual(await page.browser.history(), before, "a drag moves no history");
			await at(page, address(deployFix, ["~thing", notes]));
			seen = (await historyMoves(page)).length;
			await page.browser.click(`[data-thing-open='${ideas}']`);
			await at(page, address(deployFix, ["~thing", ideas]));
			await page.browser.wait(
				`[...document.querySelectorAll("[data-coding-area] [data-pane-group]")].some((group) => group.querySelector("[data-pane-tab='${thingPane(notes)}']") !== null && group.querySelector("[data-pane-tab='${thingPane(ideas)}']") !== null)`,
			);
			await moved(page, seen, ["pushState"], "the next open");
			await page.browser.screenshot(join(SHOTS, "session-area-1300-split.png"));
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("places the agent's open without the focus: no history step, its tab active in a pane not focused, else unseen with its dot until shown", async () => {
		const { w, deployFix } = await areaWorld(DESKTOP);
		try {
			const { page } = w;
			const [plan, notes] = [await makeNotes(w, "Plan"), await makeNotes(w, "Deploy notes")];
			for (const thing of [plan, notes]) await writeCall(w, "thing_open", thing);
			await page.browser.click("[data-transcript-activity]");
			await page.browser.wait(`document.querySelectorAll("[data-thing-show]").length === 2`);
			const before = await page.browser.history();
			await page.browser.click(`[data-thing-show='${plan}']`);
			await page.browser.wait(drawn(thingPane(plan)));
			assert.deepEqual(await page.browser.history(), before, "no history step");
			await at(page, address(deployFix));
			assert.equal(
				await page.browser.evaluate(`document.querySelector("[data-pane-unseen='${thingPane(plan)}']") === null`),
				true,
				"shown at once: no dot",
			);
			// The person looks at Plan: the agent's next open joins its pane as a tab without taking it over.
			await settledArea(page);
			await page.browser.click(`[data-coding-area] [data-pane-tab='${thingPane(plan)}'] button`);
			await at(page, address(deployFix, ["~thing", plan]));
			await page.browser.click(`[data-thing-show='${notes}']`);
			await page.browser.wait(`document.querySelector("[data-pane-unseen='${thingPane(notes)}']") !== null`);
			assert.equal(await page.browser.evaluate(drawn(thingPane(plan))), true, "Plan still shows");
			await at(page, address(deployFix, ["~thing", plan]));
			await page.browser.screenshot(join(SHOTS, "session-area-1300-unseen.png"));
			await settledArea(page);
			await page.browser.click(`[data-coding-area] [data-pane-tab='${thingPane(notes)}'] [role='tab']`);
			await page.browser.wait(drawn(thingPane(notes)));
			await gone(page, `[data-pane-unseen='${thingPane(notes)}']`);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("gives the transcript the whole area when the last view closes, and a reload keeps the layout and the focused view", async () => {
		const { w, deployFix } = await areaWorld(DESKTOP);
		try {
			const { page } = w;
			const plan = await makeNotes(w, "Plan");
			await page.open(address(deployFix, ["~thing", plan]));
			await page.browser.wait(drawn(thingPane(plan)));
			await page.browser.click(`[data-coding-side-toggle='${NOTES}']`);
			await at(page, address(deployFix, ["~side", NOTES]));
			await page.browser.reload();
			await page.browser.wait(`document.querySelector("[data-side-entry='notes']") !== null`);
			await at(page, address(deployFix, ["~side", NOTES]));
			assert.equal(
				await page.browser.evaluate(
					`document.querySelector("[data-coding-area] [data-pane-tab='${thingPane(plan)}']") !== null`,
				),
				true,
				"the thing kept its tab",
			);
			await page.browser.click(`[data-coding-area] [data-pane-close='${sidePane(NOTES)}']`);
			await at(page, address(deployFix, ["~thing", plan]));
			await page.browser.click(`[data-coding-area] [data-pane-close='${thingPane(plan)}']`);
			await at(page, address(deployFix));
			assert.equal(await groups(page), 1, "the transcript alone");
			assert.equal(
				await page.browser.evaluate(`document.querySelector("[data-coding-area] [data-pane-solo]") === null`),
				true,
			);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("drops a session's stored area when it is met archived", async () => {
		const { w, deployFix } = await areaWorld(DESKTOP, ["~side", NOTES]);
		try {
			const { page } = w;
			await page.browser.wait(`document.querySelector("[data-side-entry='notes']") !== null`);
			await page.browser.wait(storedArea(w.deployFix));
			await w.store((store, ctx) =>
				store.setArchived({ parent: w.p3, workspace: w.deployFix, archived: true }, ctx),
			);
			// The page goes up to the project; the frame met the session archived on its way and dropped its area.
			await at(page, address([w.pi, w.p3]));
			await eventually(
				() => page.browser.evaluate<boolean>(storedArea(w.deployFix)),
				(stored) => !stored,
			);
			// Restored, the session starts afresh: the transcript alone.
			await w.store((store, ctx) =>
				store.setArchived({ parent: w.p3, workspace: w.deployFix, archived: false }, ctx),
			);
			await page.open(address(deployFix));
			await page.browser.wait(`document.querySelector("[data-coding-area] [data-composer]") !== null`);
			assert.equal(await groups(page), 1);
		} finally {
			await w.close();
		}
	});

	it("falls back in place from a part the registry doesn't have, and from `~thing` where no session is focused", async () => {
		const { w, deployFix } = await areaWorld(DESKTOP, ["~side", "example.pane"]);
		try {
			const { page } = w;
			await at(page, address(deployFix));
			const project = [w.pi, w.p3];
			await page.open(address(project, ["~thing", "t1"]));
			await at(page, address(project));
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("keeps an entry whose plugin went stored, not shown, and shows it again when it comes back", async () => {
		const { w, deployFix, file } = await goneWorld(DESKTOP);
		try {
			const { page } = w;
			await page.browser.click(`[data-coding-side-toggle='${GONE}']`);
			await at(page, address(deployFix, ["~side", GONE]));
			await page.browser.wait(`document.querySelector("[data-side-entry='gone']") !== null`);
			await rm(file);
			await page.server.apply(context);
			// Its plugin gone, the address falls back to the transcript in place, and its pane goes.
			await at(page, address(deployFix));
			await gone(page, `[data-coding-area] [data-pane-tab='${sidePane(GONE)}']`);
			assert.equal(await groups(page), 1);
			await writeFile(file, GONE_PLUGIN);
			await page.server.apply(context);
			await page.browser.wait(
				`document.querySelector("[data-coding-area] [data-pane-tab='${sidePane(GONE)}']") !== null`,
			);
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});
