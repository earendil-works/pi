// The view order on the page (`use-view-order.ts`) and a workspace's row facts: the order reads the workspace's `info`
// (its kind and what it opens with), never its `activity`, so a turn's facts (when last touched, what it asks of its
// viewers) make no new pick: the page host and an app's `HostedView`, keyed on the pick, render nothing again. Run with
// `node --import @earendil-works/pi-roam/v1/testing/page` (testing.md, "The page, stand-ins").

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, plugin, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, type StandInPlace } from "@earendil-works/pi-roam/v1/testing/page";
import { useWorkspace, workspaceView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useEffect } from "react";
import { useViewOrder, type ViewPick } from "../src/things/use-view-order.ts";

const probe = plugin("view-order-probe");
const pi = ids.workspace("pi");
const webshop = ids.workspace("webshop");

/** Pi > webshop, a project with a workspace view any place has. */
const TREE: StandInPlace = {
	workspace: pi,
	kind: ids.kind("pi.things.pi"),
	name: "Root",
	children: [
		{ workspace: webshop, kind: ids.kind("pi.coding.project"), name: "webshop", facts: { attention: "none" } },
	],
};

const Wide = () => null;

const facet = defineFacet((_host, self) => {
	workspaceView(self, { id: probe.view("wide"), title: { namespace: "x", key: "y", params: [] }, component: Wide });
});

/** Each pick the order made, in order (a pick kept is not pushed again). */
const picks: ViewPick[] = [];

/** The order's pick for `workspace` on a page, recorded as it changes. */
function Pick({ workspace }: { readonly workspace: WorkspaceId }) {
	const pick = useViewOrder({ kind: "workspace", workspace }, { where: "page" });
	useEffect(() => {
		picks.push(pick);
	}, [pick]);
	return <p>{pick.kind}</p>;
}

/** The workspace's row facts, shown: when they arrived on the page. */
function Facts({ workspace }: { readonly workspace: WorkspaceId }) {
	const held = useWorkspace(workspace, ACTIVITY);
	if (held.kind !== "ready") return <p>{held.kind}</p>;
	const { attention, touchedAt } = held.held.data.activity;
	return <p>{`${attention} at ${touchedAt}`}</p>;
}

const ACTIVITY = ["activity"] as const;

describe("the view order and a workspace's row facts", () => {
	let page: PageStandIns | undefined;
	afterEach(() => {
		picks.length = 0;
		return page?.close(context);
	});

	it("keeps its pick, the same object, across the workspace's row facts", async () => {
		page = await pageStandIns({ tree: TREE, facets: [{ name: "view-order-probe", facet }] }, context);
		page.render(
			<>
				<Pick workspace={webshop} />
				<Facts workspace={webshop} />
			</>,
		);
		await page.screen.findByText("view");
		await page.screen.findByText("none at 0");
		// The pick drawn is recorded by its effect, which may run after the text shows.
		await waitFor(() => assert.equal(picks.at(-1)?.kind, "view"));
		const recorded = picks.length;
		const first = picks.at(-1);
		page.behavior.setFacts(webshop, { attention: "working" });
		await page.screen.findByText("working at 0");
		page.behavior.setFacts(webshop, { touchedAt: ids.epochMs(1000) });
		await page.screen.findByText("working at 1000");
		page.behavior.setFacts(webshop, { attention: "none" });
		await page.screen.findByText("none at 1000");
		const anew = picks.length - recorded;
		assert.equal(anew, 0, `the same view picked anew ${anew} times for three fact changes`);
		assert.ok(picks.at(-1) === first);
		assert.deepEqual(page.errors, []);
	});
});
