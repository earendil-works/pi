// A session's area (`session-area.tsx`, `area-moves.ts`) in a page (`test/coding-page.tsx`), with the side
// entries of `test/plugins/coding-side`: a session met archived drops its stored area (the page going up to its
// place), and restored it starts afresh with the transcript alone; two frames placed side by side by another app
// (`test/plugins/coding-frame-probe`) each move their own views only, never navigating (on a phone the two sheets each take a temporary step). A thing's view
// (`ViewContent`) whose view order fails (its `Locate` hold refused) shows the failure's words, not "Not available"
// (Astra, ERNDL-1789 milestone 2). The "+" shows a dot while it offers a thing of the session not open, at phone and
// desktop: gone once the thing has its tab (the side entries alone show none), back once it is closed; New… where the
// session makes something opens the add sheet at the session, none where it makes nothing. The area in a browser on the real server: `session-area.test.ts` (ERNDL-1768).

// roam-test: plugins test/plugins/chrome-kinds

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Locate, type SessionId, sessionOf } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { waitFor } from "@testing-library/dom";
import { at, codingPage } from "../../../test/coding-page.tsx";
import { CardKind } from "../../../test/plugins/chrome-kinds/contract.ts";
import chromeKinds from "../../../test/plugins/chrome-kinds/web.tsx";
import codingFrameProbe from "../../../test/plugins/coding-frame-probe/web.tsx";
import codingSide from "../../../test/plugins/coding-side/web.tsx";
import { absent, gone, here, present, worldPage } from "../../../test/world-page.tsx";
import { Areas, paneOfView } from "../area-grid.ts";
import type { AreaActions } from "../area-moves.ts";
import { ViewContent } from "../session-area.tsx";
import { addView, pathTo, press } from "./app-page.ts";

const NOTES = "roam-test-coding-side.notes";
const OTHER = "roam-test-coding-side.other";
const TRANSCRIPT = "transcript";
const SIDE = [{ name: "coding-side", facet: codingSide }];

/** Whether the page stores session `session`'s main conversation's area. */
function storedArea(session: SessionId): boolean {
	return Object.keys(localStorage).some((key) => key.endsWith(`:${Areas.name}:${session}`));
}

describe("a session's area", () => {
	it("drops a session's stored area when it is met archived", async () => {
		const { page, pi, p3, deployFix } = await codingPage(
			{ viewport: DESKTOP, facets: SIDE },
			({ pi, p3, deployFix }) => ({ address: pathTo([pi, p3, deployFix], `/-/~side/${NOTES}?app=pi.coding.app`) }),
		);
		await present("[data-side-entry='notes']");
		await waitFor(() => assert.ok(storedArea(deployFix), "the area stored"));
		// Archived: gone for the reader. The page goes up to the project; the frame met it on its way and dropped its area.
		await page.things.setArchived({ workspace: deployFix, parent: p3, archived: true });
		await waitFor(() => assert.equal(here(), at([pi, p3])));
		await waitFor(() => assert.ok(!storedArea(deployFix), "the stored area dropped"));
		// Restored, the session starts afresh: the transcript alone.
		await gone(`[data-coding-row='${deployFix}']`);
		await page.things.setArchived({ workspace: deployFix, parent: p3, archived: false });
		await press(page, `[data-coding-row='${deployFix}']`);
		await present(`[data-coding-session='${deployFix}']`);
		await present("[data-coding-area] [data-fake-transcript]");
		await page.loaded();
		assert.equal(document.querySelectorAll("[data-coding-area] [data-pane-group]").length, 1, "the transcript alone");
		assert.ok(absent("[data-side-entry]"), "the entry gone");
	});
});

/** The focused view of session `session`'s placed frame (its area's `data-coding-area`). */
const placedFocus = (session: SessionId) =>
	document.querySelector<HTMLElement>(`[data-coding-session='${session}'] [data-coding-area]`)?.dataset.codingArea;

for (const viewport of [PHONE, DESKTOP]) {
	const form = viewport.phone ? "phone" : "desktop";
	describe(`a session's frame placed by another app (${form})`, () => {
		it(`moves its own views only, two side by side, without navigating (${form})`, async () => {
			const {
				page,
				deployFix,
				second,
				address: shown,
			} = await codingPage(
				{ viewport, facets: [...SIDE, { name: "coding-frame-probe", facet: codingFrameProbe }] },
				async ({ pi, p3, session }) => ({
					second: await session("Second", p3),
					address: pathTo([pi, p3], "?app=roam-coding-frame-probe.app"),
				}),
			);
			const inFrame = (session: SessionId, selector: string) => `[data-coding-session='${session}'] ${selector}`;
			for (const session of [deployFix, second]) await present(inFrame(session, "[data-coding-add]"));
			// Each frame's header is its own, in the frame: none of it goes to the window's title bar.
			for (const session of [deployFix, second]) await present(inFrame(session, "[data-coding-session-header]"));
			await page.loaded();
			assert.ok(absent("[data-title-bar] [data-coding-session-header]"), "none in the bar");
			const since = page.moves.length;
			await addView(page, NOTES, inFrame(deployFix, "[data-coding-add]"));
			await present(inFrame(deployFix, "[data-side-entry='notes'][data-side-page='start']"));
			assert.equal(placedFocus(deployFix), `side:${NOTES}`, "its entry focused");
			assert.equal(placedFocus(second), TRANSCRIPT, "the other frame unmoved");
			await press(page, inFrame(deployFix, "[data-side-go]"));
			await present(inFrame(deployFix, "[data-side-page='start-next']"));
			await addView(page, OTHER, inFrame(second, "[data-coding-add]"));
			await present(inFrame(second, "[data-side-entry='other']"));
			assert.equal(placedFocus(second), `side:${OTHER}`);
			assert.equal(placedFocus(deployFix), `side:${NOTES}`, "the first frame kept");
			const close = viewport.phone ? "data-coding-chip-close" : "data-pane-close";
			await press(page, inFrame(deployFix, `[${close}='side:${NOTES}']`));
			await waitFor(() => assert.equal(placedFocus(deployFix), TRANSCRIPT));
			await waitFor(() => assert.ok(document.querySelector(inFrame(deployFix, "[data-side-entry]")) === null));
			assert.equal(placedFocus(second), `side:${OTHER}`, "the second frame kept");
			assert.equal(here(), shown, "the address untouched");
			const sheet = [
				{ kind: "push", to: shown },
				{ kind: "traverse", to: shown },
			];
			assert.deepEqual(page.moves.slice(since), viewport.phone ? [...sheet, ...sheet] : [], "only the two sheets");
		});
	});
}

/** Deploy fix's page at `viewport` with the side entries and Plan, a card, in it, for its owner or a Participant of Pi. */
const withPlan = (viewport: Viewport, reader: "owner" | "participant" = "owner") =>
	codingPage(
		{
			viewport,
			as: reader === "owner" ? "owner" : "outsider",
			facets: [...SIDE, { name: "chrome-kinds", facet: chromeKinds }],
		},
		async ({ pi, p3, deployFix, thing, role }) => {
			if (reader === "participant") await role(pi, reader);
			return { plan: await thing(CardKind, "Plan", deployFix), address: at([pi, p3, deployFix]) };
		},
	);

for (const viewport of [PHONE, DESKTOP]) {
	const form = viewport.phone ? "phone" : "desktop";
	describe(`a session area's "+" (${form})`, () => {
		it(`shows a dot while it offers a thing not open, none once it has its tab, again once closed (${form})`, async () => {
			const { page, plan } = await withPlan(viewport);
			const add = await present("[data-coding-add]");
			await present("[data-coding-add] [data-coding-add-unopened]");
			assert.equal(add.getAttribute("aria-label"), "Add a view, things here not open");
			await press(page, "[data-coding-add]");
			await press(page, `[data-coding-add-thing='${plan}']`);
			const pane = `thing:${plan}`;
			const close = viewport.phone ? `[data-coding-chip-close='${pane}']` : `[data-pane-close='${pane}']`;
			await present(close);
			// The side entries are still offered, but nothing of the session is hidden behind the "+".
			await waitFor(() => assert.equal(document.querySelectorAll("[data-coding-add-unopened]").length, 0));
			const after = await present("[data-coding-add]");
			assert.equal(after.getAttribute("aria-label"), "Add a view");
			await press(page, close);
			await present("[data-coding-add] [data-coding-add-unopened]");
		});

		it(`offers New… where the session makes something, opening its add sheet at the session (${form})`, async () => {
			const { page, deployFix } = await withPlan(viewport);
			await press(page, "[data-coding-add]");
			await press(page, "[data-coding-add-new]");
			await present(`[data-things-add-thing="${deployFix}"]`);
		});

		it(`offers no New… where the session makes nothing (${form})`, async () => {
			// A Participant makes nothing there.
			const { page } = await withPlan(viewport, "participant");
			await press(page, "[data-coding-add]");
			await present("[data-coding-add-item]");
			await page.loaded();
			assert.ok(absent("[data-coding-add-new]"), "no New…");
		});
	});
}

/** An area's moves that do nothing: the case moves nowhere. */
const ACT: AreaActions = {
	focus: () => {},
	close: () => {},
	arrange: () => {},
	piece: () => {},
	seen: () => {},
	add: () => {},
};

describe("a session area's thing", () => {
	// Astra, milestone 2: a failed pick drew "Not available".
	it("shows the failure's words where its view order fails", async () => {
		const { page, note } = await worldPage({ builtIns: ["things"] }, async ({ thing }) => ({
			note: await thing(DocumentKind, "Q"),
		}));
		page.calls.refuseHolds(Locate, "The thing's place can't be looked up.");
		page.render(
			<ViewContent
				act={ACT}
				conversation={undefined}
				entry={undefined}
				onKeep={() => undefined}
				pane={paneOfView({ kind: "thing", thing: note, piece: [] })}
				piece={[]}
				session={sessionOf(page.team)}
				thing={note}
			/>,
		);
		await waitFor(() =>
			assert.match(
				document.querySelector("[data-error-line]")?.textContent ?? "",
				/The thing's place can't be looked up\./,
			),
		);
		assert.ok(absent("[data-things-not-available]"));
	});
});
