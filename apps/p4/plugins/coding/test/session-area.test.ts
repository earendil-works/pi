// A session's area in the coding app on a desktop (`area-moves.ts`, `session-area.tsx`; target §20 "The session frame",
// §21 "Back, reload, links"), from the side entries and cards of `test/plugins/coding-side` and notes made in Deploy
// fix, with the exact history moves of each step: the transcript alone at first (one pane under its one tab); a header
// toggle opens its entry split off to the transcript's right at 60/40, pressed while open (a push), the entry's `go`
// pushes and its `replace` replaces, its × closes in place (the transcript whole again) and Back reopens it; a thing
// opens with the focus (`~thing/<thing>`, a push) shown where it lives, a second as a tab in that pane, a drag of it to
// the pane's edge splits it off and the next open goes where it landed; a press on a card in the transcript while a
// thing is focused is that card's open alone (the card a button: one push, no focus of the transcript before it), so
// Back returns to the thing, and a press in the transcript that opens nothing focuses it in place (a replace); a view's
// open pressed while a press's move waits behind a traversal is that open alone too, Back returning where the press
// left the page, and so is a sheet opened from a thing's Settings face (a kind with no view of its own); a press
// waiting behind a traversal composes with the view's replace after it (also across a render in between), and a press
// whose move Back dropped or the browser refused never keeps the next press of that view from moving; a press folding
// onto a deep link's entry below keeps the document; the agent's open (no focus; its card pressed from the keyboard, as
// the agent's own open comes with no press) moves no history and keeps the address, its tab active in a pane not
// focused, inactive with its dot in the focused one until shown; closing the last view gives the transcript the whole
// area; a reload keeps the layout and the focused view; a session met archived drops its stored area; a part the
// registry doesn't have and `~thing` where no session is focused fall back in place; an entry whose plugin went keeps
// its place across a resize of the views shown, which take its room whole; a tab dragged away and released back on
// itself moves no history. Shots at 1300 px. Placed by another app (`SessionFrame`, `test/plugins/coding-frame-probe`),
// at both widths, two frames side by side each open, move and close their own views, the address and the history
// untouched, each header in its frame, not in the window's title bar. Skipped without `P4_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, sessionOf } from "@earendil-works/p4/v1";
import { InstructionsKind } from "@earendil-works/p4/v1/prompt";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { BROWSER_SKIP, DESKTOP, PHONE, SHOTS } from "@earendil-works/p4/v1/testing";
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
	OTHER,
	SIDE,
	settledArea,
	sidePane,
	thingPane,
	visible,
	writeCall,
} from "../../../test/coding-area.ts";
import { codingWorld } from "../../../test/coding-world.ts";
import { HOLD_TRAVERSALS, TRACK_TRAVERSALS, TRAVERSALS_SETTLED } from "../../../test/held-traversals.ts";
import { at, historyMoves, recordHistory } from "../../../test/page-tools.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";
import { Areas, areaPart, TRANSCRIPT } from "../area-grid.ts";

/** The shares of the area's splits, in document order, as the grid writes them. */
const SHARES = `[...document.querySelectorAll("[data-coding-area] [data-share]")].map((cell) => cell.dataset.share)`;

/** The area's shares as one text, to tell a resize. */
const SHARES_TEXT = `${SHARES}.join(" ")`;

/** An expression: whether the pane `pane` is the active one of its group (its view drawn). */
function drawn(pane: string): string {
	return `document.querySelector("[data-coding-area] [data-pane='${pane}'] [data-coding-view]") !== null`;
}

/** An expression: whether session `session`'s stored area is in this browser's storage. */
function storedArea(session: SessionId): string {
	return `Object.keys(localStorage).some((key) => key.endsWith(${JSON.stringify(`:${Areas.name}:${areaPart(session, null)}`)}))`;
}

describe("a session's area on a desktop", { skip: BROWSER_SKIP }, () => {
	it("opens an entry from its toggle beside the transcript at 60/40, steps through its pieces, closes in place, and Back reopens it", async () => {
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
			const [plan, notes] = [await makeNotes(w, "Plan"), await makeNotes(w, "Deploy notes")];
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
			await page.browser.click(`[data-coding-side-toggle='${NOTES}']`);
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
				await page.browser.click(`[data-coding-side-toggle='${NOTES}']`);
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
				await page.browser.click(`[data-coding-side-toggle='${NOTES}']`);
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
			assert.equal(await visible(page, `[data-coding-area] [data-pane-solo='${TRANSCRIPT}']`), true);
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

	// Astra, ERNDL-1790 round 1: a hidden group kept its rectangle (the shown cells' grow factors summed under 1), so
	// Chat took 585 of 976 px with the rest blank.
	it("gives an entry's room to the views shown once its plugin went", async () => {
		const { w, deployFix, file } = await goneWorld(DESKTOP);
		try {
			const { page } = w;
			await page.browser.click(`[data-coding-side-toggle='${GONE}']`);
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
			await page.browser.click(`[data-coding-side-toggle='${NOTES}']`);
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

	// The contexts report's C3: the area handed the grid a tree without the views of entries the registry lacked, and
	// stored the tree a resize handed back, so the entry's view was gone when its plugin came back.
	it("keeps an entry whose plugin went in its group across a resize of the views shown", async () => {
		const { w, deployFix, file } = await goneWorld(DESKTOP);
		try {
			const { page } = w;
			const files = "pi.files.pane";
			await page.browser.click(`[data-coding-side-toggle='${GONE}']`);
			await at(page, address(deployFix, ["~side", GONE]));
			await page.browser.click(`[data-coding-side-toggle='${files}']`);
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

/** An app placing a session frame for each session right in the address's place. */
const FRAME_PROBE = "test/plugins/coding-frame-probe";

/** An expression: the focused view of session `session`'s placed frame (its area's `data-coding-area`). */
function placedFocus(session: SessionId): string {
	return `document.querySelector("[data-coding-session='${session}'] [data-coding-area]")?.dataset.codingArea`;
}

for (const [name, viewport] of [
	["phone", PHONE],
	["desktop", DESKTOP],
] as const) {
	describe(`a session's frame placed by another app (${name})`, { skip: BROWSER_SKIP }, () => {
		it("moves its own views only, two side by side, never the address or the history", async () => {
			const w = await codingWorld(viewport, "light", "owner", [SIDE, FRAME_PROBE]);
			try {
				const { page } = w;
				const { browser } = page;
				const second = sessionOf(
					await w.store((store, ctx) =>
						store.makeWorkspace(
							{ kind: SessionWorkspace.name, workspace: w.p3, name: "Second", input: {}, by: BY },
							ctx,
						),
					),
				);
				await recordHistory(page);
				const shown = address([w.pi, w.p3], [], "?app=p4-coding-frame-probe.app");
				await page.open(shown);
				const inFrame = (session: SessionId, selector: string) => `[data-coding-session='${session}'] ${selector}`;
				for (const session of [w.deployFix, second])
					await browser.wait(
						`document.querySelector(${JSON.stringify(inFrame(session, `[data-coding-side-toggle='${NOTES}']`))}) !== null`,
					);
				await browser.wait(
					`document.querySelector(${JSON.stringify(inFrame(w.deployFix, "[data-composer]"))}) !== null`,
				);
				// Each frame's header is its own: none of it goes to the window's title bar.
				assert.equal(
					await browser.evaluate(
						`document.querySelector("[data-title-bar] :is([data-coding-session-header], [data-title-bar-title])")`,
					),
					null,
					"the frames' headers in the frames",
				);
				const since = (await historyMoves(page)).length;
				await browser.click(inFrame(w.deployFix, `[data-coding-side-toggle='${NOTES}']`));
				await browser.wait(
					`document.querySelector(${JSON.stringify(inFrame(w.deployFix, "[data-side-entry='notes'][data-side-page='start']"))}) !== null`,
				);
				assert.equal(await browser.evaluate(placedFocus(w.deployFix)), sidePane(NOTES), "its entry focused");
				assert.equal(await browser.evaluate(placedFocus(second)), TRANSCRIPT, "the other frame unmoved");
				await browser.settled(inFrame(w.deployFix, "[data-coding-area]"));
				await browser.click(inFrame(w.deployFix, "[data-side-go]"));
				await browser.wait(
					`document.querySelector(${JSON.stringify(inFrame(w.deployFix, "[data-side-page='start-next']"))}) !== null`,
				);
				await browser.click(inFrame(second, `[data-coding-side-toggle='${OTHER}']`));
				await browser.wait(
					`document.querySelector(${JSON.stringify(inFrame(second, "[data-side-entry='other']"))}) !== null`,
				);
				assert.equal(await browser.evaluate(placedFocus(second)), sidePane(OTHER));
				assert.equal(await browser.evaluate(placedFocus(w.deployFix)), sidePane(NOTES), "the first frame kept");
				await browser.click(inFrame(w.deployFix, `[data-coding-side-toggle='${NOTES}']`));
				await browser.wait(`${placedFocus(w.deployFix)} === ${JSON.stringify(TRANSCRIPT)}`);
				await gone(page, inFrame(w.deployFix, "[data-side-entry]"));
				assert.equal(await browser.evaluate(placedFocus(second)), sidePane(OTHER), "the second frame kept");
				assert.equal(await browser.evaluate("location.pathname + location.search"), shown, "the address untouched");
				await moved(page, since, [], "no history moved");
				noErrors(w);
			} finally {
				await w.close();
			}
		});
	});
}
