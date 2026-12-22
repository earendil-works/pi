// A session's area (`session-area.tsx`, `area-moves.ts`) on page stand-ins (`coding-stand-ins.tsx`), with the side
// entries of `test/plugins/coding-side`: a session met archived drops its stored area (the page going up to its
// place), and restored it starts afresh with the transcript alone; two frames placed side by side by another app
// (`test/plugins/coding-frame-probe`) each move their own views only, never navigating (on a phone the two sheets each take a temporary step). A thing's view
// (`ViewContent`) whose view order fails (its `Locate` hold refused) shows the failure's words, not "Not available"
// (Astra, ERNDL-1789 milestone 2). The "+" shows a dot while it offers a thing of the session not open, at phone and
// desktop: gone once the thing has its tab (the side entries alone show none), back once it is closed; New… where the
// session makes something opens the add sheet at the session, none where it makes nothing. The area in a browser on the real server: `session-area.test.ts` (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	Locate,
	type SessionId,
	ThingPlace,
} from "@earendil-works/pi-roam/v1";
import { DESKTOP, ids, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { addView, at, codingStandIns, DEPLOY_FIX, P3, PI, sessionPlace } from "../../../test/coding-stand-ins.tsx";
import { pathTo } from "../../../test/page-tools.ts";
import { CardKind } from "../../../test/plugins/chrome-kinds/contract.ts";
import chromeKinds from "../../../test/plugins/chrome-kinds/web.tsx";
import codingFrameProbe from "../../../test/plugins/coding-frame-probe/web.tsx";
import codingSide from "../../../test/plugins/coding-side/web.tsx";
import { Areas, paneOfView } from "../area-grid.ts";
import type { AreaActions } from "../area-moves.ts";
import { ViewContent } from "../session-area.tsx";

const NOTES = "roam-test-coding-side.notes";
const OTHER = "roam-test-coding-side.other";
const TRANSCRIPT = "transcript";
const SIDE = [{ name: "coding-side", facet: codingSide }];

let page: PageStandIns | undefined;

afterEach(async () => {
	await page?.close(context);
	page = undefined;
});

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

/** Whether the page stores session `session`'s main conversation's area. */
function storedArea(session: SessionId): boolean {
	return Object.keys(localStorage).some((key) => key.endsWith(`:${Areas.name}:${session}`));
}

describe("a session's area on stand-ins", () => {
	it("drops a session's stored area when it is met archived", async () => {
		page = await codingStandIns(
			{
				address: pathTo([PI, P3, DEPLOY_FIX], `/-/~side/${NOTES}?app=pi.coding.app`),
				viewport: DESKTOP,
				facets: SIDE,
			},
			context,
		);
		await present("[data-side-entry='notes']");
		await waitFor(() => assert.ok(storedArea(DEPLOY_FIX), "the area stored"));
		// Archived: gone for the reader. The page goes up to the project; the frame met it on its way and dropped its area.
		page.behavior.setTicks(DEPLOY_FIX, "none");
		await waitFor(() => assert.equal(page!.history.url, at([PI, P3])));
		await waitFor(() => assert.ok(!storedArea(DEPLOY_FIX), "the stored area dropped"));
		const storage = { ...localStorage };
		await page.close(context);
		// Restored, the session starts afresh: the transcript alone.
		page = await codingStandIns(
			{ address: at([PI, P3, DEPLOY_FIX]), viewport: DESKTOP, facets: SIDE, storage },
			context,
		);
		await present(`[data-coding-session='${DEPLOY_FIX}']`);
		await present("[data-coding-area] [data-fake-transcript]");
		assert.equal(document.querySelectorAll("[data-coding-area] [data-pane-group]").length, 1, "the transcript alone");
		assert.deepEqual(page.errors, []);
	});
});

/** The focused view of session `session`'s placed frame (its area's `data-coding-area`). */
const placedFocus = (session: SessionId) =>
	document.querySelector<HTMLElement>(`[data-coding-session='${session}'] [data-coding-area]`)?.dataset.codingArea;

for (const viewport of [PHONE, DESKTOP]) {
	const form = viewport.phone ? "phone" : "desktop";
	describe(`a session's frame placed by another app (${form})`, () => {
		it(`moves its own views only, two side by side, without navigating (${form})`, async () => {
			const second = ids.session("second");
			const shown = pathTo([PI, P3], "?app=roam-coding-frame-probe.app");
			page = await codingStandIns(
				{
					address: shown,
					viewport,
					facets: [...SIDE, { name: "coding-frame-probe", facet: codingFrameProbe }],
					inP3: [sessionPlace(second, "Second")],
				},
				context,
			);
			const inFrame = (session: SessionId, selector: string) => `[data-coding-session='${session}'] ${selector}`;
			for (const session of [DEPLOY_FIX, second]) await present(inFrame(session, "[data-coding-add]"));
			// Each frame's header is its own, in the frame: none of it goes to the window's title bar.
			for (const session of [DEPLOY_FIX, second]) await present(inFrame(session, "[data-coding-session-header]"));
			assert.ok(document.querySelector("[data-title-bar] [data-coding-session-header]") === null, "none in the bar");
			const since = page.log.moves.length;
			await addView(page, NOTES, inFrame(DEPLOY_FIX, "[data-coding-add]"));
			await present(inFrame(DEPLOY_FIX, "[data-side-entry='notes'][data-side-page='start']"));
			assert.equal(placedFocus(DEPLOY_FIX), `side:${NOTES}`, "its entry focused");
			assert.equal(placedFocus(second), TRANSCRIPT, "the other frame unmoved");
			await page.user.click(await present(inFrame(DEPLOY_FIX, "[data-side-go]")));
			await present(inFrame(DEPLOY_FIX, "[data-side-page='start-next']"));
			await addView(page, OTHER, inFrame(second, "[data-coding-add]"));
			await present(inFrame(second, "[data-side-entry='other']"));
			assert.equal(placedFocus(second), `side:${OTHER}`);
			assert.equal(placedFocus(DEPLOY_FIX), `side:${NOTES}`, "the first frame kept");
			const close = viewport.phone ? "data-coding-chip-close" : "data-pane-close";
			await page.user.click(await present(inFrame(DEPLOY_FIX, `[${close}='side:${NOTES}']`)));
			await waitFor(() => assert.equal(placedFocus(DEPLOY_FIX), TRANSCRIPT));
			await waitFor(() => assert.ok(document.querySelector(inFrame(DEPLOY_FIX, "[data-side-entry]")) === null));
			assert.equal(placedFocus(second), `side:${OTHER}`, "the second frame kept");
			assert.equal(page.history.url, shown, "the address untouched");
			const sheet = [
				{ kind: "push", to: shown },
				{ kind: "traverse", to: shown },
			];
			assert.deepEqual(
				page.log.moves.slice(since),
				viewport.phone ? [...sheet, ...sheet] : [],
				"only the two sheets",
			);
			assert.deepEqual(page.errors, []);
		});
	});
}

for (const viewport of [PHONE, DESKTOP]) {
	const form = viewport.phone ? "phone" : "desktop";
	describe(`a session area's "+" (${form})`, () => {
		it(`shows a dot while it offers a thing not open, none once it has its tab, again once closed (${form})`, async () => {
			const plan = ids.thing("plan", CardKind);
			page = await codingStandIns(
				{
					address: pathTo([PI, P3, DEPLOY_FIX], "?app=pi.coding.app"),
					viewport,
					facets: [...SIDE, { name: "chrome-kinds", facet: chromeKinds }],
					serve: [standIn(CardKind, () => ({ size: constant("big") }))],
					thingsInDeployFix: [{ thing: plan, kind: CardKind.name, name: "Plan", ticks: ["use"] }],
				},
				context,
			);
			const add = await present("[data-coding-add]");
			await present("[data-coding-add] [data-coding-add-unopened]");
			assert.equal(add.getAttribute("aria-label"), "Add a view (some things here aren't open)");
			await page.user.click(add);
			await page.user.click(await present(`[data-coding-add-thing='${plan}']`));
			const pane = `thing:${plan}`;
			const close = viewport.phone ? `[data-coding-chip-close='${pane}']` : `[data-pane-close='${pane}']`;
			await present(close);
			// The side entries are still offered, but nothing of the session is hidden behind the "+".
			await waitFor(() => assert.equal(document.querySelectorAll("[data-coding-add-unopened]").length, 0));
			const after = await present("[data-coding-add]");
			assert.equal(after.getAttribute("aria-label"), "Add a view");
			await page.user.click(await present(close));
			await present("[data-coding-add] [data-coding-add-unopened]");
			assert.deepEqual(page.errors, []);
		});

		it(`offers New… where the session makes something, opening its add sheet at the session (${form})`, async () => {
			page = await codingStandIns(
				{
					address: pathTo([PI, P3, DEPLOY_FIX], "?app=pi.coding.app"),
					viewport,
					facets: [...SIDE, { name: "chrome-kinds", facet: chromeKinds }],
					deployFixMakes: [CardKind.name],
				},
				context,
			);
			await page.user.click(await present("[data-coding-add]"));
			await page.user.click(await present("[data-coding-add-new]"));
			await present(`[data-things-add-thing="${DEPLOY_FIX}"]`);
			assert.deepEqual(page.errors, []);
		});

		it(`offers no New… where the session makes nothing (${form})`, async () => {
			page = await codingStandIns(
				{
					address: pathTo([PI, P3, DEPLOY_FIX], "?app=pi.coding.app"),
					viewport,
					facets: [...SIDE, { name: "chrome-kinds", facet: chromeKinds }],
				},
				context,
			);
			await page.user.click(await present("[data-coding-add]"));
			await present("[data-coding-add-item]");
			assert.ok(document.querySelector("[data-coding-add-new]") === null, "no New…");
			assert.deepEqual(page.errors, []);
		});
	});
}

const ROOT = ids.workspace("pi");
const TEAM = ids.workspace("team");
const THING = ids.thing("q");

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
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	// Astra, milestone 2: a failed pick drew "Not available".
	it("shows the failure's words where its view order fails", async () => {
		page = await pageStandIns(
			{
				tree: {
					workspace: ROOT,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					children: [
						{
							workspace: TEAM,
							kind: ids.kind("pi.coding.project"),
							name: "Team",
							things: [{ thing: THING, kind: ids.kind("roam-test.area-thing"), name: "Q", ticks: ["read"] }],
						},
					],
				},
				builtIns: ["things"],
				serve: [
					{
						serve: (host) =>
							host.serve(ThingPlace, () => ({ workspace: constant(TEAM) }), {
								admit: () => constant(allow({})),
							}),
					},
				],
			},
			context,
		);
		page.behavior.failHolds(Locate, "The thing's place can't be looked up.");
		page.render(
			<ViewContent
				act={ACT}
				conversation={undefined}
				entry={undefined}
				onKeep={() => undefined}
				pane={paneOfView({ kind: "thing", thing: THING, piece: [] })}
				piece={[]}
				session={ids.session("s")}
				thing={THING}
			/>,
		);
		await waitFor(() =>
			assert.match(
				document.querySelector("[data-error-line]")?.textContent ?? "",
				/The thing's place can't be looked up\./,
			),
		);
		assert.ok(document.querySelector("[data-things-not-available]") === null);
		assert.deepEqual(page.errors, []);
	});
});
