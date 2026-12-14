// `HostedView` without a view id (`hosted-view.tsx`), on page stand-ins: it draws what the view order picks in a tab, the
// target's view; the generic Settings face for a thing whose order ends there (a kind with no view of its own); "Not
// available" for a target the reader isn't present at; with a view id asked that isn't offered, "Not available" as
// before. Run with `node --import @earendil-works/p4/v1/testing/page`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, plugin } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { HostedView, type Target, workspaceView } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";

const pi = ids.workspace("pi");
const team = ids.workspace("team");
const plain = ids.thing("plain");

const probe = plugin("p4-hosted-probe");
const probeMessages = probe.messages({ en: { view: "Probe" } });
const PROBE_VIEW = probe.view("probe");

/** The workspace's probe view: its id, drawn. */
function ProbeView() {
	return <p data-probe-view="" />;
}

const facet = defineFacet((_host, self) => {
	workspaceView(self, { id: PROBE_VIEW, title: probeMessages.message("view"), component: ProbeView });
});

/** A page over Pi with `team` (a plain thing in it, of a kind with no view) and the probe's workspace view. */
function open(): Promise<PageStandIns> {
	return pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				children: [
					{
						workspace: team,
						kind: ids.kind("pi.things.workspace"),
						name: "Team",
						things: [{ thing: plain, kind: ids.kind("p4-hosted-probe.plain"), name: "Plain", ticks: ["read"] }],
					},
				],
			},
			builtIns: ["things"],
			facets: [{ name: "p4-hosted-probe", facet }],
			address: `/w/${pi}`,
		},
		context,
	);
}

/** `target` hosted with no view id, its piece empty. */
function Hosted({ target, view }: { readonly target: Target; readonly view?: typeof PROBE_VIEW }) {
	return <HostedView onPiece={() => {}} piece={[]} target={target} view={view} />;
}

describe("HostedView without a view id", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("draws the view the order picks, Not available once the reader isn't present there", async () => {
		page = await open();
		page.render(<Hosted target={{ kind: "workspace", workspace: team }} />);
		await waitFor(() => assert.ok(document.querySelector("[data-probe-view]") !== null));
		page.behavior.setTicks(team, "none");
		await waitFor(() => assert.ok(document.querySelector("[data-things-not-available]") !== null));
		assert.ok(document.querySelector("[data-probe-view]") === null);
		assert.deepEqual(page.errors, []);
	});

	it("draws the generic Settings face of a thing whose order ends there; Not available when a view id is asked", async () => {
		page = await open();
		const target = { kind: "thing", workspace: team, thing: plain } as const;
		page.render(<Hosted target={target} />);
		await waitFor(() => assert.ok(document.querySelector('[data-things-settings="thing"]') !== null));
		page.render(<Hosted target={target} view={PROBE_VIEW} />);
		await waitFor(() => assert.ok(document.querySelector("[data-things-not-available]") !== null));
		assert.ok(document.querySelector("[data-things-settings]") === null);
		assert.deepEqual(page.errors, []);
	});
});
