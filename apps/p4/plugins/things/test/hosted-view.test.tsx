// `HostedView` without a view id (`hosted-view.tsx`), on page stand-ins: it draws what the view order picks in a tab, the
// target's view; the generic Settings face for a thing whose order ends there (a kind with no view of its own); "Not
// available" for a target the reader isn't present at; nothing while the order loads; a failed hold's words, for a
// workspace and a bare row's workspace alike; the Settings face keyed by its target; with a view id asked that isn't
// offered, "Not available" as before. Run with `node --import @earendil-works/p4/v1/testing/page`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, plugin, type ThingId, Workspace } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { componentOf, HostedView, Settings, type Target, useLocate, workspaceView } from "@earendil-works/p4/v1/web";
import type { ComponentEntry } from "@earendil-works/p4/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { type ComponentProps, useState } from "react";

const pi = ids.workspace("pi");
const team = ids.workspace("team");
const plain = ids.thing("plain");
const other = ids.thing("other");
/** A thing the reader isn't let in on: a bare row, which a manager there opens in its Settings face. */
const bare = ids.thing("bare");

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

/**
 * A page over Pi with `team` (plain things in it, of a kind with no view, one a bare row) and the probe's workspace
 * view; `allowWarnings`, why the case lets the page warn; `components`, stand-ins of tokens.
 */
function open(allowWarnings?: string, components: readonly ComponentEntry[] = []): Promise<PageStandIns> {
	return pageStandIns(
		{
			components,
			...(allowWarnings === undefined ? {} : { allowWarnings }),
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				children: [
					{
						workspace: team,
						kind: ids.kind("pi.things.workspace"),
						name: "Team",
						things: [
							{ thing: plain, kind: ids.kind("p4-hosted-probe.plain"), name: "Plain", ticks: ["read"] },
							{ thing: other, kind: ids.kind("p4-hosted-probe.plain"), name: "Other", ticks: ["read"] },
							{ thing: bare, kind: ids.kind("p4-hosted-probe.plain"), name: "Bare", ticks: [] },
						],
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

	it("draws nothing while the order loads", async () => {
		page = await open();
		page.frames.gate("");
		page.render(<Hosted target={{ kind: "workspace", workspace: team }} />);
		await waitFor(() => assert.ok(page!.frames.held().length > 0, "the page asked"));
		assert.ok(document.querySelector("[data-probe-view],[data-things-not-available],[data-error-line]") === null);
		page.frames.release();
		await waitFor(() => assert.ok(document.querySelector("[data-probe-view]") !== null));
	});

	// Astra, milestone 2: a failed hold was drawn as "Not available", also for a bare row's workspace.
	for (const target of [
		{ kind: "workspace", workspace: team },
		{ kind: "thing", workspace: team, thing: bare },
	] as const) {
		it(`draws a failed hold's words for a ${target.kind === "workspace" ? "workspace" : "bare thing"}`, async () => {
			page = await open("a hold the test breaks is reported");
			failHolds(page, Workspace.name);
			page.render(<Hosted target={target} />);
			await waitFor(() =>
				assert.ok(document.querySelector("[data-error-line], [data-things-not-available]") !== null),
			);
			assert.ok(
				/test hold down/.test(document.querySelector("[data-error-line]")?.textContent ?? ""),
				"a failed hold draws its own words, not Not available",
			);
		});
	}

	// Astra, milestone 2: a replaced Settings face kept one thing's state for the next.
	it("keys the Settings face it falls back to by its target", async () => {
		page = await open(undefined, [componentOf(Settings, StatefulSettings, { replaces: true })]);
		const thing = (each: ThingId) => ({ kind: "thing", workspace: team, thing: each }) as const;
		// The next target held already, so its order answers at once: no loading between the two faces.
		page.render(<Prehold target={thing(plain)} />);
		await waitFor(() => assert.equal(shownProp(), plain));
		page.render(<Prehold target={thing(other)} />);
		// Once the face draws for the next target, the target it kept in its state says whether it is a face of its own.
		await waitFor(() => assert.equal(shownProp(), other));
		assert.equal(
			document.querySelector<HTMLElement>("[data-stateful-settings]")?.dataset.kept,
			other,
			"the next target gets a Settings face of its own",
		);
		assert.deepEqual(page.errors, []);
	});
});

/** `target` hosted beside a hold of the other thing's `Locate`, which keeps its order answered. */
function Prehold({ target }: { readonly target: Target }) {
	useLocate({ kind: "thing", workspace: team, thing: other });
	return <Hosted target={target} />;
}

/** A Settings face showing the target it is given and keeping the one it first drew in its state (`data-kept`). */
function StatefulSettings({ target }: ComponentProps<typeof Settings>) {
	const id = target.kind === "thing" ? target.thing : target.workspace;
	const [first] = useState(id);
	return (
		<p data-kept={first} data-stateful-settings="">
			{id}
		</p>
	);
}

/** The target the Settings face is given now. */
const shownProp = () => document.querySelector("[data-stateful-settings]")?.textContent;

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
