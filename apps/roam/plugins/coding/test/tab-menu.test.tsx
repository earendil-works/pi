// What a session's tabs say they show (`session-area.tsx`, `Pane.shows`), read through the items a plugin adds to their
// own menus (`test/plugins/tab-menu`), on a desktop (the tab's context menu) and a phone (its row's ⋯ in the sheet of
// tabs): Chat its session, a side entry its part, a thing where it is seen from with its kind (living in the session, or
// in the place above it), each of a tab not in use too; nothing for a thing the reader can't see, whose menu stays as it
// was. The menus themselves: `plugins/layout/test/tab-menu.test.tsx`.

// roam-test: plugins test/plugins/chrome-kinds

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ThingId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, ids, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { navigate } from "@earendil-works/pi-roam/v1/web";
import type { TabShows } from "@earendil-works/pi-roam/v1/web/layout";
import { waitFor } from "@testing-library/dom";
import { codingPage } from "../../../test/coding-page.tsx";
import { CardKind } from "../../../test/plugins/chrome-kinds/contract.ts";
import chromeKinds from "../../../test/plugins/chrome-kinds/web.tsx";
import codingSide from "../../../test/plugins/coding-side/web.tsx";
import tabMenu from "../../../test/plugins/tab-menu/web.tsx";
import { gone, present } from "../../../test/world-page.tsx";
import { addView, pathTo, press } from "./app-page.ts";

const NOTES = "roam-test-coding-side.notes";

const INSTALL = "[data-tab-action='roam-test-tab-menu.install']";

/** Deploy fix at `viewport` with Plan, a card in it, in a tab of its own, and Roadmap, a card in the project above. */
async function opened(viewport: Viewport, shown?: ThingId) {
	const world = await codingPage(
		{
			viewport,
			facets: [
				{ name: "coding-side", facet: codingSide },
				{ name: "chrome-kinds", facet: chromeKinds },
				{ name: "tab-menu", facet: tabMenu },
			],
		},
		async ({ pi, p3, deployFix, thing }) => {
			const plan = await thing(CardKind, "Plan", deployFix);
			return {
				plan,
				roadmap: await thing(CardKind, "Roadmap", p3),
				address: pathTo([pi, p3, deployFix], `/-/~thing/${shown ?? plan}?app=pi.coding.app`),
			};
		},
	);
	await present(tab(viewport, `thing:${shown ?? world.plan}`));
	return world;
}

/** A tab of the strip, or of the grid. */
const tab = (viewport: Viewport, pane: string) =>
	viewport.phone ? `[data-coding-chip='${pane}'] [role='tab']` : `[data-pane-tab='${pane}'] [role='tab']`;

/** Runs the plugin's item in `pane`'s own menu; what it was told the tab shows. */
async function shows(page: ComponentPage, viewport: Viewport, pane: string): Promise<TabShows | undefined> {
	const before = window.tabMenuRuns?.length ?? 0;
	if (viewport.phone) {
		await press(page, "[data-coding-strip] [data-pane-group-menu]");
		await press(page, `[data-tab-menu-open='${pane}']`);
		await press(page, `[data-tab-menu='${pane}'] ${INSTALL}`);
	} else {
		await page.user.click(await present(tab(viewport, pane)), "right");
		await press(page, `[data-pane-menu='${pane}'][data-open] ${INSTALL}`);
	}
	await waitFor(() => assert.equal(window.tabMenuRuns?.length, before + 1, `${pane}'s item ran`));
	await present("[data-test-install]");
	await press(page, "[data-sheet-close]");
	await gone("[data-test-install]");
	return window.tabMenuRuns!.at(-1);
}

for (const viewport of [DESKTOP, PHONE]) {
	const form = viewport.phone ? "phone" : "desktop";
	describe(`what a session's tabs show (${form})`, () => {
		it(`is the session for Chat, a side entry's part, and a thing with its kind, in use or not (${form})`, async () => {
			const { page, deployFix, plan } = await opened(viewport);
			const host = { kind: "session", session: deployFix };
			// Notes takes Plan's group and the focus: Plan and Chat are not in use.
			await addView(page, NOTES);
			await present("[data-side-entry='notes']");
			assert.deepEqual(await shows(page, viewport, `thing:${plan}`), {
				host,
				kind: "thing",
				target: { kind: "thing", workspace: deployFix, thing: plan },
				thingKind: CardKind.name,
			});
			assert.deepEqual(await shows(page, viewport, "transcript"), {
				host,
				kind: "workspace",
				target: { kind: "workspace", workspace: deployFix },
				workspaceKind: SessionWorkspace.name,
			});
			assert.deepEqual(await shows(page, viewport, `side:${NOTES}`), {
				host,
				kind: "part",
				target: undefined,
				part: NOTES,
				piece: [],
			});
			await present("[data-side-entry='notes']");
			assert.deepEqual(page.errors, []);
		});
	});
}

describe("a thing's tab in a session", () => {
	it("names the place the thing is seen from: where it lives, above the session", async () => {
		const { page, p3, roadmap, pi, deployFix } = await opened(DESKTOP);
		navigate(pathTo([pi, p3, deployFix], `/-/~thing/${roadmap}?app=pi.coding.app`));
		await present(tab(DESKTOP, `thing:${roadmap}`));
		await page.loaded();
		assert.deepEqual((await shows(page, DESKTOP, `thing:${roadmap}`))?.target, {
			kind: "thing",
			workspace: p3,
			thing: roadmap,
		});
	});

	it("says nothing for a thing the reader can't see: its menu has the close actions alone", async () => {
		const missing = ids.thing("missing");
		const { page } = await opened(DESKTOP, missing);
		await page.loaded();
		await waitFor(async () => {
			assert.equal((await present(tab(DESKTOP, `thing:${missing}`))).textContent, "Not available");
		});
		await page.user.click(await present(tab(DESKTOP, `thing:${missing}`)), "right");
		const menu = await present(`[data-pane-menu='thing:${missing}'][data-open]`);
		assert.deepEqual(
			[...menu.querySelectorAll("[role='menuitem']")].map((item) => item.textContent),
			["Close"],
		);
	});
});
