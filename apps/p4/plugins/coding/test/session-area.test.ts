// A session's area in the coding app on a desktop (`area-moves.ts`, `session-area.tsx`; target §20 "The session frame",
// §21 "Back, reload, links"), from the side entries and cards of `test/plugins/coding-side` and documents made in
// Deploy fix, with the exact history moves of each step: the transcript alone at first (one pane under its one tab); a pick
// from the "+" after Chat's tab opens its entry split off to the transcript's right at 60/40 (a push), the menu offering
// it no more while it is open, the entry's `go` pushes and its `replace` replaces, its × closes in place (the transcript
// whole again) and Back reopens it; a pick from the "+" of a group with none right of it splits off to its right; a
// thing opens with the focus (`~thing/<thing>`, a push) shown where it lives, a second as a tab in that pane, a drag of
// it to the pane's edge splits it off and the next open goes where it landed; a press on a card in the transcript while
// a thing is focused is that card's open alone (the card a button: one push, no focus of the transcript before it), so
// Back returns to the thing, and a press in the transcript that opens nothing focuses it in place (a replace); a view's
// open pressed while a press's move waits behind a traversal is that open alone too, Back returning where the press
// left the page, and so is a sheet opened from a thing's Settings face (a kind with no view of its own); a press
// waiting behind a traversal composes with the view's replace after it (also across a render in between), and a press
// whose move Back dropped or the browser refused never keeps the next press of that view from moving; a press folding
// onto a deep link's entry below keeps the document; the agent's open (no focus; its card pressed from the keyboard, as
// the agent's own open comes with no press) moves no history and keeps the address, its tab active in a pane not
// focused, inactive with its dot in the focused one until shown; closing the last view gives the transcript the whole
// area; a reload keeps the layout and the focused view; a part the registry doesn't have and `~thing` where no session
// is focused fall back in place; an entry whose plugin went keeps its place across a resize of the views shown, which
// take its room whole; a tab dragged away and released back on itself moves no history, and one released away from
// itself is kept by nothing once it is gone (GC). Shots at 1300 px. A session met archived dropping its stored area,
// and two frames placed side by side by another app, are page stand-ins' (`session-area.stand-ins.test.tsx`,
// ERNDL-1768). Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { InstructionsKind } from "@earendil-works/p4/v1/prompt";
import { BROWSER_SKIP, DESKTOP, type OpenedPage, SHOTS } from "@earendil-works/p4/v1/testing";
import {
	address,
	areaWorld,
	GONE,
	GONE_PLUGIN,
	gone,
	goneWorld,
	groups,
	makeDocument,
	moved,
	NOTES,
	noErrors,
	OTHER,
	settledArea,
	sidePane,
	thingPane,
	visible,
	writeCall,
} from "../../../test/coding-area.ts";
import { HOLD_TRAVERSALS, TRACK_TRAVERSALS, TRAVERSALS_SETTLED } from "../../../test/held-traversals.ts";
import { addView, at, historyMoves, press } from "../../../test/page-tools.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { TRANSCRIPT } from "../area-grid.ts";

/** The shares of the area's splits, in document order, as the grid writes them. */
const SHARES = `[...document.querySelectorAll("[data-coding-area] [data-share]")].map((cell) => cell.dataset.share)`;

/** The area's shares as one text, to tell a resize. */
const SHARES_TEXT = `${SHARES}.join(" ")`;

/** The id of the group holding pane `pane`'s tab. */
function groupOf(page: OpenedPage, pane: string): Promise<string | undefined> {
	return page.browser.evaluate(
		`document.querySelector("[data-coding-area] [data-pane-tab='${pane}']")?.closest("[data-pane-group]")?.dataset.paneGroup`,
	);
}

/** An expression: whether the pane `pane` is the active one of its group (its view drawn). */
function drawn(pane: string): string {
	return `document.querySelector("[data-coding-area] [data-pane='${pane}'] [data-coding-view]") !== null`;
}

describe("a session's area on a desktop", { skip: BROWSER_SKIP }, () => {
	it("adds an entry from Chat's + beside it at 60/40, steps through its pieces, closes in place, and Back reopens it", async () => {
		const { w, deployFix } = await areaWorld(DESKTOP);
		try {
			const { page } = w;
			await page.browser.wait(`document.querySelector("[data-coding-area] [data-composer]") !== null`);
			assert.equal(await groups(page), 1, "the transcript alone");
			assert.equal(
				await visible(page, `[data-coding-area] [data-pane-solo='${TRANSCRIPT}']`),
				true,
				"the transcript alone under its one tab",
			);
			await page.browser.screenshot(join(SHOTS, "session-area-1300-alone.png"));
			let seen = (await historyMoves(page)).length;
			await addView(page, NOTES);
			await at(page, address(deployFix, ["~side", NOTES]));
			await page.browser.wait(
				`document.querySelector("[data-side-entry='notes'][data-side-page='start']") !== null`,
			);
			seen = await moved(page, seen, ["pushState"], "the pick opens the entry");
			assert.equal(await groups(page), 2, "split off");
			assert.deepEqual(await page.browser.evaluate(SHARES), ["0.600", "0.400"], "the transcript keeps 60 %");
			assert.equal(
				await visible(page, `[data-coding-area] [data-pane-solo='${sidePane(NOTES)}']`),
				true,
				"its one tab",
			);
			// Open, it is offered no more; the menu closes with Escape, moving nothing.
			await press({ page }, "[data-coding-add]");
			await page.browser.wait(`document.querySelector("[data-coding-add-menu] [data-coding-add-item]") !== null`);
			const offered = await page.browser.evaluate<readonly string[]>(
				`[...document.querySelectorAll("[data-coding-add-menu] [data-coding-add-item]")].map((item) => item.dataset.codingAddItem)`,
			);
			assert.ok(!offered.includes(NOTES), `not offered while open: ${JSON.stringify(offered)}`);
			await page.browser.escape();
			await gone(page, "[data-coding-add-menu]");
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
			assert.equal(await visible(page, `[data-coding-area] [data-pane-solo='${TRANSCRIPT}']`), true);
			// Back reopens it where the placement rule puts it: split off to the transcript's right again.
			await page.browser.back();
			await at(page, address(deployFix, ["~side", NOTES]));
			await page.browser.wait(`document.querySelector("[data-side-page='start']") !== null`);
			assert.equal(await groups(page), 2, "split off");
			// The "+" of Notes' group, with no group right of it, splits off to its right.
			await addView(page, OTHER, `[data-coding-add='${await groupOf(page, sidePane(NOTES))}']`);
			await at(page, address(deployFix, ["~side", OTHER]));
			assert.deepEqual(
				await page.browser.evaluate(
					`[...document.querySelectorAll("[data-coding-area] [data-pane-group]")].map((group) => [...group.querySelectorAll("[data-pane-tab]")].map((tab) => tab.dataset.paneTab))`,
				),
				[[TRANSCRIPT], [sidePane(NOTES)], [sidePane(OTHER)]],
				"right of Notes",
			);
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
				await makeDocument(w, "Plan"),
				await makeDocument(w, "Deploy notes"),
				await makeDocument(w, "Ideas"),
			];
			for (const thing of [plan, notes, ideas]) await writeCall(w, "thing_open", thing);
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
			// The press on Ideas' card opens it: the open's push is the only step, no focus of the transcript before it.
			seen = await moved(page, seen, ["pushState"], "the next open");
			await page.browser.screenshot(join(SHOTS, "session-area-1300-split.png"));
			// Notes' tab (a step), then Plan's card from the transcript: its open alone.
			await settledArea(page);
			await page.browser.click(`[data-coding-area] [data-pane-tab='${thingPane(notes)}'] [role='tab']`);
			await at(page, address(deployFix, ["~thing", notes]));
			seen = await moved(page, seen, ["pushState"], "Notes' tab");
			await page.browser.click(`[data-thing-open='${plan}']`);
			await at(page, address(deployFix, ["~thing", plan]));
			seen = await moved(page, seen, ["pushState"], "a press that opens: one step");
			// A press in the transcript that opens nothing focuses it in place: a plain replace, Notes below.
			await settledArea(page);
			await page.browser.click(`[data-coding-area] [data-pane='${TRANSCRIPT}']`);
			await at(page, address(deployFix));
			await moved(page, seen, ["replaceState"], "a press that opens nothing: in place");
			// Back returns to each thing shown before.
			await page.browser.back();
			await at(page, address(deployFix, ["~thing", notes]));
			await page.browser.back();
			await at(page, address(deployFix, ["~thing", ideas]));
			await page.browser.back();
			await at(page, address(deployFix, ["~thing", notes]));
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("places the agent's open without the focus: no history step, its tab active in a pane not focused, else unseen with its dot until shown", async () => {
		const { w, deployFix } = await areaWorld(DESKTOP);
		try {
			const { page } = w;
			const [plan, notes] = [await makeDocument(w, "Plan"), await makeDocument(w, "Deploy notes")];
			for (const thing of [plan, notes]) await writeCall(w, "thing_open", thing);
			await page.browser.wait(`document.querySelectorAll("[data-thing-show]").length === 2`);
			// The agent's open, which comes with its call, never with a press: each card's show is pressed from the
			// keyboard, as the agent's own open comes with no pointer at all.
			const show = async (thing: string) => {
				await page.browser.evaluate(`document.querySelector("[data-thing-show='${thing}']").focus()`);
				await page.browser.enter();
			};
			const before = await page.browser.history();
			await show(plan);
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
			await show(notes);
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

	// Astra, ERNDL-1770 review round 1: a press's focus replace went ahead of a view's open waiting behind a traversal, so
	// Back from the open landed on the view instead of the transcript.
	it("takes a view's open pressed while a traversal is on its way as that open alone", async () => {
		const { w, deployFix } = await areaWorld(DESKTOP);
		try {
			const { page } = w;
			await addView(page, NOTES);
			await at(page, address(deployFix, ["~side", NOTES]));
			await settledArea(page);
			await page.browser.evaluate(TRACK_TRAVERSALS);
			await page.browser.evaluate(HOLD_TRAVERSALS);
			// Chat focused in place, folded onto the entry below: its traversal held.
			await page.browser.click(`[data-coding-area] [data-pane='${TRANSCRIPT}']`);
			await at(page, address(deployFix));
			await page.browser.wait(`document.querySelector("[data-coding-area]").dataset.codingArea === "${TRANSCRIPT}"`);
			const seen = (await historyMoves(page)).length;
			// Notes' go, a button: its push waits behind the traversal, with no focus replace ahead of it.
			await page.browser.click("[data-side-go]");
			await page.browser.evaluate("window.releaseTraversals()");
			await page.browser.evaluate(TRAVERSALS_SETTLED);
			await at(page, address(deployFix, ["~side", NOTES, "start-next"]));
			// The held traversal is made once released, then the open.
			await moved(page, seen, ["traverseTo", "pushState"], "the open alone, after the traversal");
			await page.browser.back();
			await at(page, address(deployFix));
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	// Astra, ERNDL-1770 review round 2: a sheet opened from a thing's Settings face (its kind has no view) focused the
	// pane first, so Back closing the sheet landed on the thing instead of the transcript.
	it("takes a sheet opened from a thing's Settings face in a pane not focused as that open alone", async () => {
		const { w, deployFix } = await areaWorld(DESKTOP);
		try {
			const { page } = w;
			const rules = await w.store((store, ctx) =>
				store.make(
					{
						kind: InstructionsKind.name,
						workspace: w.deployFix,
						name: "Rules",
						input: { text: "A rule." },
						by: BY,
					},
					ctx,
				),
			);
			await page.open(address(deployFix, ["~thing", rules]));
			await page.browser.wait(`document.querySelector("[data-instructions-text]") !== null`);
			await settledArea(page);
			await page.browser.click(`[data-coding-area] [data-pane-tab='${TRANSCRIPT}'] [role='tab']`);
			await at(page, address(deployFix));
			await settledArea(page);
			const seen = (await historyMoves(page)).length;
			await page.browser.click("[data-instructions-text]");
			await page.browser.wait(`document.querySelector("[data-instructions-editor]") !== null`);
			await moved(page, seen, ["pushState"], "the sheet's step alone");
			await page.browser.back();
			await gone(page, "[data-instructions-editor]");
			await at(page, address(deployFix));
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	// Astra, ERNDL-1734 round 1: a press waiting behind a traversal left the view's own replace in the stored area only,
	// and its address landed after it, without it. Also across a render in between (a resize from the keyboard), with
	// the replace from the keyboard (no press of its own to focus Notes again).
	it("composes a press waiting behind a traversal with the view's own replace after it", async () => {
		for (const between of [false, true]) {
			const { w, deployFix } = await areaWorld(DESKTOP);
			try {
				const { page } = w;
				await addView(page, NOTES);
				await at(page, address(deployFix, ["~side", NOTES]));
				await page.browser.wait(`document.querySelector("[data-side-page='start']") !== null`);
				await settledArea(page);
				await page.browser.evaluate(TRACK_TRAVERSALS);
				await page.browser.evaluate(HOLD_TRAVERSALS);
				// Chat focused in place, folded onto the entry below: its traversal held.
				await page.browser.click(`[data-coding-area] [data-pane='${TRANSCRIPT}']`);
				await at(page, address(deployFix));
				await page.browser.wait(
					`document.querySelector("[data-coding-area]").dataset.codingArea === "${TRANSCRIPT}"`,
				);
				if (between) {
					// A press in Notes (its focus waits behind the traversal), the area drawn again, then its own replace.
					await page.browser.click(`[data-coding-area] [data-pane='${sidePane(NOTES)}']`);
					const shares = await page.browser.evaluate<string>(SHARES_TEXT);
					await page.browser.evaluate(`document.querySelector("[data-coding-area] [data-pane-divider]").focus()`);
					for (const type of ["keyDown", "keyUp"])
						await page.browser.call("Input.dispatchKeyEvent", {
							type,
							key: "ArrowRight",
							code: "ArrowRight",
							windowsVirtualKeyCode: 39,
						});
					await page.browser.wait(`${SHARES_TEXT} !== ${JSON.stringify(shares)}`);
					await page.browser.evaluate(`document.querySelector("[data-side-replace]").focus()`);
					await page.browser.enter();
				} else {
					// A press in Notes (its focus waits behind the traversal), then its own replace. A press on the replace
					// itself is that button's act alone, focusing nothing (a control).
					await page.browser.click(`[data-coding-area] [data-pane='${sidePane(NOTES)}']`);
					await page.browser.evaluate(`document.querySelector("[data-side-replace]").focus()`);
					await page.browser.enter();
				}
				await page.browser.evaluate("window.releaseTraversals()");
				await page.browser.evaluate(TRAVERSALS_SETTLED);
				assert.equal(
					await page.browser.evaluate("location.pathname + location.search"),
					address(deployFix, ["~side", NOTES, "start-again"]),
					"the view's replace after the press",
				);
				noErrors(w);
			} finally {
				await w.close();
			}
		}
	});

	// Astra, ERNDL-1734 round 1 recheck: a pending focus kept after its move was dropped (Back) or refused swallowed the
	// next press of that view.
	it("makes the next press of a view whose focus was dropped by Back or refused by the browser", async () => {
		for (const lost of ["dropped", "refused"]) {
			const { w, deployFix } = await areaWorld(DESKTOP);
			try {
				const { page } = w;
				const here = "location.pathname + location.search";
				const notes = `[data-coding-area] [data-pane='${sidePane(NOTES)}']`;
				const chat = `[data-coding-area] [data-pane='${TRANSCRIPT}']`;
				await addView(page, NOTES);
				await at(page, address(deployFix, ["~side", NOTES]));
				await settledArea(page);
				if (lost === "dropped") {
					await page.browser.evaluate(TRACK_TRAVERSALS);
					await page.browser.evaluate(HOLD_TRAVERSALS);
					// Chat focused in place, folded onto the entry below: its traversal held.
					await page.browser.click(chat);
					await at(page, address(deployFix));
					await page.browser.wait(
						`document.querySelector("[data-coding-area]").dataset.codingArea === "${TRANSCRIPT}"`,
					);
					const from = await page.browser.evaluate<number>("navigation.currentEntry.index");
					// A press in Notes waits behind the traversal; the person's Back drops it.
					await page.browser.click(notes);
					await page.browser.back();
					await page.browser.wait(`navigation.currentEntry.index === ${from - 1}`);
					await page.browser.evaluate("window.releaseTraversals()");
					await page.browser.evaluate(TRAVERSALS_SETTLED);
					assert.equal(await page.browser.evaluate(here), address(deployFix), "Back dropped the press's move");
					await settledArea(page);
					await page.browser.click(notes);
					await page.browser.evaluate(TRAVERSALS_SETTLED);
					assert.equal(await page.browser.evaluate(here), address(deployFix, ["~side", NOTES]), "the next press");
					noErrors(w);
				} else {
					// The browser refuses the press's replace (WebKit past its rate), then takes the next one.
					await page.browser.evaluate(
						`(() => { const real = history.replaceState.bind(history); history.replaceState = () => { history.replaceState = real; throw new DOMException("refused", "SecurityError"); }; })()`,
					);
					await page.browser.click(chat);
					assert.equal(await page.browser.evaluate(here), address(deployFix, ["~side", NOTES]), "refused");
					await page.browser.click(chat);
					assert.equal(await page.browser.evaluate(here), address(deployFix), "the next press");
					assert.equal(page.browser.errors.length, 1, "the refusal reported");
				}
			} finally {
				await w.close();
			}
		}
	});

	// Astra, ERNDL-1734 round 1 (it held): a press folding onto a deep link's entry below stays in the document.
	it("keeps the document when a press in a deep-linked view folds onto the entry below", async () => {
		const { w, deployFix } = await areaWorld(DESKTOP);
		try {
			const { page } = w;
			await page.browser.wait(`document.querySelector("[data-composer]") !== null`);
			await page.open(address(deployFix, ["~side", NOTES]));
			await page.browser.wait(
				`document.querySelector("[data-side-page='start']") !== null && document.querySelector("[data-composer]") !== null`,
			);
			await settledArea(page);
			await page.browser.evaluate("window.documentMarker = true");
			await page.browser.evaluate(TRACK_TRAVERSALS);
			await page.browser.click(`[data-coding-area] [data-pane='${TRANSCRIPT}']`);
			await page.browser.evaluate(TRAVERSALS_SETTLED);
			await page.browser.wait(`document.querySelector("[data-composer]") !== null`);
			await at(page, address(deployFix));
			assert.equal(await page.browser.evaluate("window.documentMarker"), true, "the same document");
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("gives the transcript the whole area when the last view closes, and a reload keeps the layout and the focused view", async () => {
		const { w, deployFix } = await areaWorld(DESKTOP);
		try {
			const { page } = w;
			const plan = await makeDocument(w, "Plan");
			await page.open(address(deployFix, ["~thing", plan]));
			await page.browser.wait(drawn(thingPane(plan)));
			// From Chat's "+": beside it, a tab of the plan's group right of it.
			await addView(page, NOTES);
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
			assert.equal(await visible(page, `[data-coding-area] [data-pane-solo='${TRANSCRIPT}']`), true);
			noErrors(w);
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
			await addView(page, GONE);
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

	// Astra, ERNDL-1790 round 1: a hidden group kept its rectangle (the shown cells' grow factors summed under 1), so
	// Chat took 585 of 976 px with the rest blank.
	it("gives an entry's room to the views shown once its plugin went", async () => {
		const { w, deployFix, file } = await goneWorld(DESKTOP);
		try {
			const { page } = w;
			await addView(page, GONE);
			await at(page, address(deployFix, ["~side", GONE]));
			await page.browser.wait(`document.querySelector("[data-side-entry='gone']") !== null`);
			await rm(file);
			await page.server.apply(context);
			await at(page, address(deployFix));
			await gone(page, `[data-coding-area] [data-pane-tab='${sidePane(GONE)}']`);
			await settledArea(page);
			const layout = await page.browser.box("[data-coding-area] [data-pane-layout]");
			const chat = await page.browser.box("[data-coding-area] [data-pane-group]");
			assert.ok(Math.abs(layout.width - chat.width) < 1, `Chat fills the area: ${chat.width} of ${layout.width}`);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	// Astra, ERNDL-1790 round 1: a tab dragged away and back to itself made, on release, a click on it, a tab press: the
	// drag moved the history.
	it("moves no history for a tab dragged away and released back on itself", async () => {
		const { w, deployFix } = await areaWorld(DESKTOP);
		try {
			const { page } = w;
			await addView(page, NOTES);
			await at(page, address(deployFix, ["~side", NOTES]));
			await page.browser.click(`[data-pane-tab="${TRANSCRIPT}"] [role="tab"]`);
			await at(page, address(deployFix));
			await settledArea(page);
			const seen = (await historyMoves(page)).length;
			const box = await page.browser.box(`[data-pane-tab="${sidePane(NOTES)}"] [role="tab"]`);
			const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
			const mouse = (type: string, dx: number) =>
				page.browser.call("Input.dispatchMouseEvent", {
					type,
					button: "left",
					buttons: type === "mouseReleased" ? 0 : 1,
					clickCount: 1,
					x: x + dx,
					y,
				});
			await mouse("mousePressed", 0);
			await mouse("mouseMoved", -170);
			await page.browser.wait(`document.querySelector("[data-pane-ghost]") !== null`);
			await mouse("mouseMoved", 0);
			await mouse("mouseReleased", 0);
			await page.browser.wait(`document.querySelector("[data-pane-ghost]") === null`);
			await settledArea(page);
			await moved(page, seen, [], "a drag back onto its own tab moves no history");
			// A later click of its own on the tab still shows it (the swallowed click was the drag's alone).
			await page.browser.click(`[data-pane-tab="${sidePane(NOTES)}"] [role="tab"]`);
			await at(page, address(deployFix, ["~side", NOTES]));
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	// Hot swap: the release's swallowed click was heard on the window, so a tab released away from itself stayed, with
	// the layout's code, until the next press anywhere.
	it("keeps nothing of a tab dragged and released away from itself once the tab is gone", async () => {
		const { w, deployFix, file } = await goneWorld(DESKTOP);
		try {
			const { page } = w;
			await page.browser.click(`[data-coding-side-toggle='${GONE}']`);
			await at(page, address(deployFix, ["~side", GONE]));
			await settledArea(page);
			const tab = `[data-pane-tab="${sidePane(GONE)}"] [role="tab"]`;
			const box = await page.browser.box(tab);
			const body = await page.browser.box(`[data-pane-body][data-pane="${sidePane(GONE)}"]`);
			const mouse = (type: string, x: number, y: number) =>
				page.browser.call("Input.dispatchMouseEvent", {
					type,
					button: "left",
					buttons: type === "mouseReleased" ? 0 : 1,
					clickCount: 1,
					x,
					y,
				});
			await mouse("mousePressed", box.x + box.width / 2, box.y + box.height / 2);
			await mouse("mouseMoved", box.x + box.width / 2 - 170, box.y + box.height / 2);
			await page.browser.wait(`document.querySelector("[data-pane-ghost]") !== null`);
			// Released in the middle of its own group's body: away from the tab, and no move.
			await mouse("mouseMoved", body.x + body.width / 2, body.y + body.height / 2);
			await mouse("mouseReleased", body.x + body.width / 2, body.y + body.height / 2);
			await page.browser.wait(`document.querySelector("[data-pane-ghost]") === null`);
			await page.browser.evaluate(
				`void (window.releasedTab = new WeakRef(document.querySelector(${JSON.stringify(tab)})))`,
			);
			// The tab goes with its plugin, with no press in between.
			await rm(file);
			await page.server.apply(context);
			await gone(page, `[data-coding-area] [data-pane-tab='${sidePane(GONE)}']`);
			for (let round = 0; round < 3; round++) {
				await page.browser.call("HeapProfiler.collectGarbage");
				await page.browser.evaluate("new Promise((done) => setTimeout(done, 0))");
			}
			assert.equal(
				await page.browser.evaluate("window.releasedTab.deref() === undefined"),
				true,
				"the tab collected",
			);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	// The contexts report's C3: the area handed the grid a tree without the views of entries the registry lacked, and
	// stored the tree a resize handed back, so the entry's view was gone when its plugin came back.
	it("keeps an entry whose plugin went in its group across a resize of the views shown", async () => {
		const { w, deployFix, file } = await goneWorld(DESKTOP);
		try {
			const { page } = w;
			const files = "pi.files.pane";
			await addView(page, GONE);
			await at(page, address(deployFix, ["~side", GONE]));
			// From Chat's "+": beside it, a tab of the entry's group right of it.
			await addView(page, files);
			await at(page, address(deployFix, ["~side", files]));
			await rm(file);
			await page.server.apply(context);
			await gone(page, `[data-coding-area] [data-pane-tab='${sidePane(GONE)}']`);
			await settledArea(page);
			const shares = await page.browser.evaluate<string>(SHARES_TEXT);
			await page.browser.evaluate(`document.querySelector("[data-coding-area] [data-pane-divider]").focus()`);
			for (const type of ["keyDown", "keyUp"])
				await page.browser.call("Input.dispatchKeyEvent", {
					type,
					key: "ArrowLeft",
					code: "ArrowLeft",
					windowsVirtualKeyCode: 37,
				});
			await page.browser.wait(`${SHARES_TEXT} !== ${JSON.stringify(shares)}`);
			await writeFile(file, GONE_PLUGIN);
			await page.server.apply(context);
			await page.browser.wait(
				`document.querySelector("[data-coding-area] [data-pane-tab='${sidePane(GONE)}']") !== null`,
			);
			assert.equal(
				await page.browser.evaluate(
					`document.querySelector("[data-coding-area] [data-pane-tab='${sidePane(GONE)}']").closest("[data-pane-group]") === document.querySelector("[data-coding-area] [data-pane-tab='${sidePane(files)}']").closest("[data-pane-group]")`,
				),
				true,
				"the entry back in its group, beside Files",
			);
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});
