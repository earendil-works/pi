// The pad plugin's item in a tab's own menu (`tab-item.ts`) in a page of a real browser, over a layout of two tabs, a pad
// and the place it is in: the pad's tab has the item, also while the other one shows, and it opens that pad in its own
// view; the place's tab has none. Run with
// `node --import @earendil-works/pi-roam/v1/testing/register --test ./test/tab-item.test.tsx`.
import assert from "node:assert/strict";
import { it } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { type Pane, type PaneId, PaneLayout, paneTree, type TabShows } from "@earendil-works/pi-roam/v1/web/layout";
import { waitFor } from "@testing-library/dom";
import { PadKind, PadView } from "../contract.ts";

const workspace = ids.workspace("team");
const thing = ids.thing("plan");
const host = { kind: "workspace", workspace } as const;

/** What a host says its tabs show: the coding app does for a session's. */
const SHOWS: Readonly<Record<string, TabShows>> = {
	plan: { host, kind: "thing", target: { kind: "thing", workspace, thing }, thingKind: PadKind.name },
	team: { host, kind: "workspace", target: { kind: "workspace", workspace }, workspaceKind: ids.kind("acme.team") },
};

const TABS = ["team", "plan"] as PaneId[];

/** The two tabs, the place's in use, on a desktop. */
async function tabs(): Promise<ComponentPage> {
	const page = await componentPage(); // the plugin's own page part is loaded with it
	const panes = TABS.map(
		(pane): Pane => ({ pane, title: pane, closable: true, content: <p>{pane}</p>, shows: SHOWS[pane] }),
	);
	page.render(
		<PaneLayout
			focused={TABS[0]}
			onChange={() => undefined}
			onClose={() => undefined}
			onFocus={() => undefined}
			panes={panes}
			tree={paneTree(TABS)}
		/>,
	);
	return page;
}

/** A right press on `pane`'s tab; the plugin's item in its menu, if it has one. */
async function item(page: ComponentPage, pane: string): Promise<HTMLElement | null> {
	const tab = await waitFor(() => {
		const found = document.querySelector<HTMLElement>(`[data-pane-tab='${pane}'] [role='tab']`);
		assert.ok(found !== null);
		return found;
	});
	await page.user.click(tab, "right");
	const menu = await waitFor(() => {
		const found = document.querySelector<HTMLElement>(`[data-pane-menu='${pane}'][data-open]`);
		assert.ok(found !== null);
		return found;
	});
	return menu.querySelector<HTMLElement>("[data-tab-action='acme.pad.open-alone']");
}

it("opens the pad of the tab it was picked on, in the pad's own view", async () => {
	const page = await tabs();
	const open = await item(page, "plan");
	assert.equal(open?.textContent, "Open on its own");
	const since = page.moves.length;
	await page.user.click(open!);
	await waitFor(() => assert.ok(page.moves.length > since, "a step"));
	const to = new URL(page.moves[since]!.to!, location.href);
	assert.ok(to.pathname.includes(workspace) && to.pathname.includes(thing), to.pathname);
	assert.equal(to.searchParams.get("view"), PadView);
});

it("is on no tab that shows something else", async () => {
	assert.ok((await item(await tabs(), "team")) === null);
});
