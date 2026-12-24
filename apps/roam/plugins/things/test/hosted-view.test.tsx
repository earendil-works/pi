// `HostedView` without a view id (`hosted-view.tsx`), in a page: it draws what the view order picks in a tab, the
// target's view; the generic Settings face for a thing whose order ends there (a kind with no view of its own); "Not
// available" for a target the reader isn't present at; nothing while the order loads; a failed hold's words, for a
// workspace and a bare row's workspace alike; the Settings face keyed by its target; with a view id asked that isn't
// offered, "Not available" as before; a piece the view can't read asked for again once, as its start; the view drawn in a command scope of its own named by the view, another target
// another scope.
// roam-test: plugins test/plugins/chrome-kinds

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defineFacet, plugin, type ThingId, Workspace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ComponentPageOptions } from "@earendil-works/pi-roam/v1/testing/component";
import {
	type Command,
	componentOf,
	HostedView,
	type OnPiece,
	Settings,
	type Target,
	useCommand,
	useLocate,
	workspaceView,
} from "@earendil-works/pi-roam/v1/web";
import { type ComponentEntry, commandsAt } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { type ComponentProps, useState } from "react";
import { TagKind } from "../../../test/plugins/chrome-kinds/contract.ts";
import { absent, present, worldPage } from "../../../test/world-page.tsx";

const probe = plugin("roam-hosted-probe");
const probeMessages = probe.messages({ en: { view: "Probe" } });
const PROBE_VIEW = probe.view("probe");

/** A command the probe view handles. */
const ProbeCommand: Command = { id: probe.id("command"), title: probeMessages.message("view") };

/** The workspace's probe view: its workspace, drawn; it handles `ProbeCommand`. */
function ProbeView({ workspace }: { readonly workspace: string }) {
	useCommand(ProbeCommand, () => undefined);
	return <p data-probe-view={workspace} />;
}

const facet = defineFacet((_host, self) => {
	workspaceView(self, { id: PROBE_VIEW, title: probeMessages.message("view"), component: ProbeView });
});

/** A view of a workspace whose piece is `ok` or none: anything else is no piece of its. */
const STRICT_VIEW = probe.view("strict");
const strict = defineFacet((_host, self) => {
	workspaceView(self, {
		id: STRICT_VIEW,
		title: probeMessages.message("view"),
		component: () => <p data-strict-view="" />,
		route: {
			parse: (piece: readonly string[]) =>
				piece.length === 0 || (piece.length === 1 && piece[0] === "ok")
					? { value: piece[0], inner: [] }
					: undefined,
			format: (value: string | undefined) => (value === undefined ? [] : [value]),
		},
	});
});

/**
 * The page of an Editor of Team, in Pi too, Team with tags (a kind with no view), one of them (`bare`) nothing she is
 * let in on: a bare row, which a manager there opens in its Settings face. `components` in the place of tokens.
 */
const open = (components: readonly ComponentEntry[] = [], facets: ComponentPageOptions["facets"] = []) =>
	worldPage(
		{ components, builtIns: ["things"], facets: [{ name: "roam-hosted-probe", facet }, ...facets] },
		async ({ pi, team, thing, role }) => {
			await role(pi, "viewer");
			const [plain, other] = [await thing(TagKind, "Plain"), await thing(TagKind, "Other")];
			const bare = await thing(TagKind, "Bare");
			await role(team, "none", { thing: bare });
			return { address: `/w/${pi}`, plain, other, bare };
		},
	);

/** `target` hosted with no view id, its piece empty. */
function Hosted({ target, view }: { readonly target: Target; readonly view?: typeof PROBE_VIEW }) {
	return <HostedView onPiece={() => {}} piece={[]} target={target} view={view} />;
}

describe("HostedView without a view id", () => {
	it("draws the view the order picks, Not available once the reader isn't present there", async () => {
		const { page } = await open();
		page.render(<Hosted target={{ kind: "workspace", workspace: page.team }} />);
		await present("[data-probe-view]");
		await page.setRole("none");
		await present("[data-things-not-available]");
		assert.ok(absent("[data-probe-view]"));
	});

	it("draws the view in a command scope of its own named by the view, another target another scope", async () => {
		const { page } = await open();
		page.render(
			<>
				<Hosted target={{ kind: "workspace", workspace: page.team }} />
				<Hosted target={{ kind: "workspace", workspace: page.pi }} />
			</>,
		);
		// Both drawn: the commands at no element are those of the page's own scope.
		const views = await Promise.all(
			[page.team, page.pi].map((workspace) => present(`[data-probe-view="${workspace}"]`)),
		);
		const [team, pi] = views.map((view) => commandsAt(view)[0]?.scope);
		assert.equal(team?.name, `view ${PROBE_VIEW}`);
		assert.equal(pi?.name, `view ${PROBE_VIEW}`);
		assert.ok(team !== pi, "another target, another scope");
	});

	it("draws the generic Settings face of a thing whose order ends there; Not available when a view id is asked", async () => {
		const { page, plain } = await open();
		const target = { kind: "thing", workspace: page.team, thing: plain } as const;
		page.render(<Hosted target={target} />);
		await present('[data-things-settings="thing"]');
		page.render(<Hosted target={target} view={PROBE_VIEW} />);
		await present("[data-things-not-available]");
		assert.ok(absent("[data-things-settings]"));
	});

	it("draws nothing while the order loads", async () => {
		const { page } = await open();
		page.frames.gate("");
		page.render(<Hosted target={{ kind: "workspace", workspace: page.team }} />);
		await waitFor(() => assert.ok(page.frames.held().length > 0, "the page asked"));
		assert.ok(absent("[data-probe-view],[data-things-not-available],[data-error-line]"));
		page.frames.release();
		await present("[data-probe-view]");
	});

	// Astra, milestone 2: a failed hold was drawn as "Not available", also for a bare row's workspace.
	for (const what of ["workspace", "bare thing"] as const) {
		it(`draws a failed hold's words for a ${what}`, async () => {
			const { page, bare } = await open();
			page.calls.refuseHolds(Workspace, "The team can't be held.");
			const target: Target =
				what === "workspace"
					? { kind: "workspace", workspace: page.team }
					: { kind: "thing", workspace: page.team, thing: bare };
			page.render(<Hosted target={target} />);
			await present("[data-error-line], [data-things-not-available]");
			assert.ok(
				/The team can't be held\./.test(document.querySelector("[data-error-line]")?.textContent ?? ""),
				"a failed hold draws its own words, not Not available",
			);
		});
	}

	it("asks its host for the view's start once, where the view can't read its piece", async () => {
		const { page } = await open([], [{ name: "roam-hosted-probe.strict", facet: strict }]);
		const asked: Parameters<OnPiece>[] = [];
		const target = { kind: "workspace", workspace: page.team } as const;
		const onPiece: OnPiece = (...ask) => void asked.push(ask);
		page.render(<HostedView onPiece={onPiece} piece={["bad"]} target={target} view={STRICT_VIEW} />);
		await present("[data-strict-view]");
		await page.loaded();
		assert.deepEqual(asked, [[[], "replace"]], "one correction in the commit");
	});

	// Astra, milestone 2: a replaced Settings face kept one thing's state for the next.
	it("keys the Settings face it falls back to by its target", async () => {
		const { page, plain, other } = await open([componentOf(Settings, StatefulSettings, { replaces: true })]);
		// The next target held already, so its order answers at once: no loading between the two faces.
		page.render(<Prehold next={other} thing={plain} workspace={page.team} />);
		await waitFor(() => assert.equal(shownProp(), plain));
		await page.loaded();
		page.render(<Prehold next={other} thing={other} workspace={page.team} />);
		// Once the face draws for the next target, the target it kept in its state says whether it is a face of its own.
		await waitFor(() => assert.equal(shownProp(), other));
		assert.equal(
			document.querySelector<HTMLElement>("[data-stateful-settings]")?.dataset.kept,
			other,
			"the next target gets a Settings face of its own",
		);
	});
});

/** `thing` hosted beside a hold of `next`'s `Locate`, which keeps its order answered. */
function Prehold({
	workspace,
	thing,
	next,
}: {
	readonly workspace: WorkspaceId;
	readonly thing: ThingId;
	readonly next: ThingId;
}) {
	useLocate({ kind: "thing", workspace, thing: next });
	return <Hosted target={{ kind: "thing", workspace, thing }} />;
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
