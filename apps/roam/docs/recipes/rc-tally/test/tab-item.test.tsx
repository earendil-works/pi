// The tally plugin's item in a tab's own menu (`tab-item.ts`) in a page of a real browser on a real Pi, over a layout of
// one tab showing a tally: it counts the tally for who may count, and for who may only see it says so in the menu, which
// stays. Run with `node --import @earendil-works/pi-roam/v1/testing/register --test ./test/tab-item.test.tsx`.
import assert from "node:assert/strict";
import { it } from "node:test";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { type PaneId, PaneLayout, paneTree } from "@earendil-works/pi-roam/v1/web/layout";
import { waitFor } from "@testing-library/dom";
import { TallyKind } from "../contract.ts";

const TAB = "tally" as PaneId;

/** The first element `selector` matches, once drawn. */
const drawn = (selector: string) =>
	waitFor(() => {
		const element = document.querySelector<HTMLElement>(selector);
		assert.ok(element !== null, selector);
		return element;
	});

/** A tally in a tab, its count as the tab's content, and the item picked from the tab's menu. */
async function picked(as: "participant" | "viewer"): Promise<ComponentPage> {
	const page = await componentPage({ as });
	const thing = await page.make(TallyKind, { name: "Visits" });
	const workspace = page.team;
	function Count() {
		const hold = useThing(TallyKind, workspace, thing, ["count"]);
		return <p data-count={hold.kind === "ready" ? hold.held.data.count : ""} />;
	}
	const shows = {
		host: { kind: "workspace", workspace },
		kind: "thing",
		target: { kind: "thing", workspace, thing },
		thingKind: TallyKind.name,
	} as const;
	page.render(
		<PaneLayout
			focused={TAB}
			onChange={() => undefined}
			onClose={() => undefined}
			onFocus={() => undefined}
			panes={[{ pane: TAB, title: "Visits", closable: true, content: <Count />, shows }]}
			tree={paneTree([TAB])}
		/>,
	);
	await drawn("[data-count='0']");
	await page.user.click(await drawn("[data-pane-tab] [role='tab']"), "right");
	await page.user.click(await drawn("[data-pane-menu][data-open] [data-tab-action='acme.tally.count-one']"));
	return page;
}

it("counts the tally the tab shows, and the menu closes", async () => {
	await picked("participant");
	await drawn("[data-count='1']");
	await waitFor(() => assert.ok(document.querySelector("[data-pane-menu][data-open]") === null, "the menu closed"));
});

it("says in the menu why it can't, to who may only see the tally", async () => {
	await picked("viewer");
	const line = await drawn("[data-pane-menu][data-open] [data-error-line]");
	assert.equal(line.textContent, "You may see this tally, not count.");
	await drawn("[data-count='0']");
});
