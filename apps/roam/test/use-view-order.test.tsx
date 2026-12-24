// The view order on the page (`use-view-order.ts`) and a workspace's row facts: the order reads the workspace's `info`
// (its kind and what it opens with), never its `activity`, so a turn's facts (when last touched, what it asks of its
// viewers) make no new pick: the page host and an app's `HostedView`, keyed on the pick, render nothing again.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defineFacet, plugin, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ids, Place } from "@earendil-works/pi-roam/v1/testing";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useWorkspace, workspaceView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useEffect } from "react";
import { useViewOrder, type ViewPick } from "../src/things/use-view-order.ts";

const probe = plugin("view-order-probe");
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
	it("keeps its pick, the same object, across the workspace's row facts", async () => {
		const page = await componentPage({ builtIns: [], facets: [{ name: "view-order-probe", facet }] });
		const { team } = page;
		page.render(
			<>
				<Pick workspace={team} />
				<Facts workspace={team} />
			</>,
		);
		await page.screen.findByText("view");
		const shown = await page.screen.findByText(/^none at \d+$/);
		const made = Number(shown.textContent!.slice("none at ".length));
		// The pick drawn is recorded by its effect, which may run after the text shows.
		await waitFor(() => assert.equal(picks.at(-1)?.kind, "view"));
		const recorded = picks.length;
		const first = picks.at(-1);
		await page.things.setFacts({ row: team, kind: Place.name, attention: "working" });
		await page.screen.findByText(`working at ${made}`);
		await page.things.setFacts({ row: team, kind: Place.name, touchedAt: ids.epochMs(made + 1000) });
		await page.screen.findByText(`working at ${made + 1000}`);
		await page.things.setFacts({ row: team, kind: Place.name, attention: "none" });
		await page.screen.findByText(`none at ${made + 1000}`);
		const anew = picks.length - recorded;
		assert.equal(anew, 0, `the same view picked anew ${anew} times for three fact changes`);
		assert.ok(picks.at(-1) === first);
		assert.deepEqual(page.errors, []);
	});
});
