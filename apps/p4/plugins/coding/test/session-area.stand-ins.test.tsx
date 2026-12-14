// A session's area (`session-area.tsx`, `area-moves.ts`) on page stand-ins (`coding-stand-ins.tsx`), with the side
// entries of `test/plugins/coding-side`: a session met archived drops its stored area (the page going up to its
// place), and restored it starts afresh with the transcript alone; two frames placed side by side by another app
// (`test/plugins/coding-frame-probe`) each move their own views only, never the address or the history. A thing's view
// (`ViewContent`) whose view order fails (its `Locate` hold refused) shows the failure's words, not "Not available"
// (Astra, ERNDL-1789 milestone 2). The area in a browser on the real server: `session-area.test.ts` (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	Locate,
	type SessionId,
	ThingPlace,
} from "@earendil-works/p4/v1";
import { DESKTOP, ids, PHONE } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import type { PaneId } from "@earendil-works/p4/v1/web/layout";
import { waitFor } from "@testing-library/dom";
import { pathTo } from "../../../test/page-tools.ts";
import codingFrameProbe from "../../../test/plugins/coding-frame-probe/web.tsx";
import codingSide from "../../../test/plugins/coding-side/web.tsx";
import { Areas, areaPart } from "../area-grid.ts";
import type { AreaActions } from "../area-moves.ts";
import { ViewContent } from "../session-area.tsx";
import { at, codingStandIns, DEPLOY_FIX, P3, PI, sessionPlace } from "./coding-stand-ins.tsx";

const NOTES = "p4-test-coding-side.notes";
const OTHER = "p4-test-coding-side.other";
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
	return Object.keys(localStorage).some((key) => key.endsWith(`:${Areas.name}:${areaPart(session, null)}`));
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
		it(`moves its own views only, two side by side, never the address or the history (${form})`, async () => {
			const second = ids.session("second");
			const shown = pathTo([PI, P3], "?app=p4-coding-frame-probe.app");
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
			for (const session of [DEPLOY_FIX, second])
				await present(inFrame(session, `[data-coding-side-toggle='${NOTES}']`));
			// Each frame's header is its own: none of it goes to the window's title bar.
			assert.ok(
				document.querySelector("[data-title-bar] :is([data-coding-session-header], [data-title-bar-title])") ===
					null,
				"the frames' headers in the frames",
			);
			const since = page.log.moves.length;
			await page.user.click(await present(inFrame(DEPLOY_FIX, `[data-coding-side-toggle='${NOTES}']`)));
			await present(inFrame(DEPLOY_FIX, "[data-side-entry='notes'][data-side-page='start']"));
			assert.equal(placedFocus(DEPLOY_FIX), `side:${NOTES}`, "its entry focused");
			assert.equal(placedFocus(second), TRANSCRIPT, "the other frame unmoved");
			await page.user.click(await present(inFrame(DEPLOY_FIX, "[data-side-go]")));
			await present(inFrame(DEPLOY_FIX, "[data-side-page='start-next']"));
			await page.user.click(await present(inFrame(second, `[data-coding-side-toggle='${OTHER}']`)));
			await present(inFrame(second, "[data-side-entry='other']"));
			assert.equal(placedFocus(second), `side:${OTHER}`);
			assert.equal(placedFocus(DEPLOY_FIX), `side:${NOTES}`, "the first frame kept");
			await page.user.click(await present(inFrame(DEPLOY_FIX, `[data-coding-side-toggle='${NOTES}']`)));
			await waitFor(() => assert.equal(placedFocus(DEPLOY_FIX), TRANSCRIPT));
			await waitFor(() => assert.ok(document.querySelector(inFrame(DEPLOY_FIX, "[data-side-entry]")) === null));
			assert.equal(placedFocus(second), `side:${OTHER}`, "the second frame kept");
			assert.equal(page.history.url, shown, "the address untouched");
			assert.deepEqual(page.log.moves.slice(since), [], "no history moved");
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
	toggle: () => {},
	conversation: () => {},
};

/** Makes every hold of `contract` on `page`'s host throw ("test hold down"): the hold's failed answer. */
function failHolds(page: PageStandIns, contract: string): void {
	const hold = page.host.hold.bind(page.host);
	Object.assign(page.host, {
		hold: (...args: Parameters<typeof hold>) => {
			if (args[0].name === contract) throw new Error("test hold down");
			return hold(...args);
		},
	});
}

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
							things: [{ thing: THING, kind: ids.kind("p4-test.area-thing"), name: "Q", ticks: ["read"] }],
						},
					],
				},
				builtIns: ["things"],
				allowWarnings: "a hold the test breaks is reported",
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
		failHolds(page, Locate.name);
		page.render(
			<ViewContent
				act={ACT}
				conversation={undefined}
				entry={undefined}
				pane={"thing:q" as PaneId}
				piece={[]}
				session={ids.session("s")}
				thing={THING}
			/>,
		);
		await waitFor(() =>
			assert.match(document.querySelector("[data-error-line]")?.textContent ?? "", /test hold down/),
		);
		assert.ok(document.querySelector("[data-things-not-available]") === null);
	});
});
