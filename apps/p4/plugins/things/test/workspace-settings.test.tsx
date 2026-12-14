// A place's things grouped as its Settings face groups them (`workspace-settings.tsx`'s `KindGroups`, drawn here
// through `HereRows`, which shares it) on page stand-ins: a kind with one thing is that thing's row; one with more is a
// fold row with their count and ▾ that opens in place (▴, no count) to its things a step in, by name, with no sheet and
// no history step, and folds again on the next press; an open fold stays open as its things change live; with
// `tap: "open"` each thing's row, inside a fold too, has its ⋯. The browser look, both widths and the inherited rows:
// `workspace-settings.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type ManagedRow, type WorkspaceId } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, type StandInPlace } from "@earendil-works/p4/v1/testing/page";
import { HereRows, RowList, useManagedThings } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { BellKind } from "../../../test/plugins/hooks-probe/contract.ts";

const pi = ids.workspace("pi");
const team = ids.workspace("team");
const gong = ids.thing("gong", BellKind);
const bell = ids.thing("bell", BellKind);
const chime = ids.thing("chime", BellKind);
const lamp = ids.thing("lamp");
const LAMP = ids.kind("p4-test.lamp");

/** Pi > Team, holding two bells and a lamp. */
const TREE: StandInPlace = {
	workspace: pi,
	kind: ids.kind("pi.things.pi"),
	name: "Root",
	children: [
		{
			workspace: team,
			kind: ids.kind("p4-test.place"),
			name: "Team",
			things: [
				{ thing: gong, kind: BellKind.name, name: "Gong", ticks: ["hear"] },
				{ thing: bell, kind: BellKind.name, name: "Bell", ticks: ["hear"] },
				{ thing: lamp, kind: LAMP, name: "Lamp", ticks: [] },
			],
		},
	],
};

/** The things living at `workspace`, as Things · N lists them. */
function Here({ workspace, tap }: { readonly workspace: WorkspaceId; readonly tap?: "open" }) {
	const managed = useManagedThings(workspace, { from: "here" });
	const rows: readonly ManagedRow[] = managed.kind === "ready" ? managed.rows : [];
	return (
		<RowList>
			<HereRows rows={rows} tap={tap} workspace={workspace} />
		</RowList>
	);
}

/** The bells' fold row, once drawn. */
const FOLD = `[data-things-kind-group="${BellKind.name}"]`;

/** The fold's state and what its end reads (the count while folded): `aria-expanded` and that text. */
function fold(): string {
	const row = document.querySelector(FOLD);
	return row === null ? "none" : `${row.getAttribute("aria-expanded")} ${row.lastElementChild?.textContent}`;
}

/** The things shown inside the fold, in order, each with its depth. */
function inside(): readonly string[] {
	return [...document.querySelectorAll<HTMLElement>("[data-things-kind-item]")].map(
		(row) => `${row.textContent} @${row.style.getPropertyValue("--row-depth")}`,
	);
}

describe("a place's things fold by kind in place", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("folds a kind of several open in place, a step in and by name, with no sheet and no history step", async () => {
		page = await pageStandIns({ tree: TREE, builtIns: ["things"] }, context);
		page.render(<Here workspace={team} />);
		await waitFor(() => assert.equal(fold(), "false 2"));
		assert.ok(document.querySelector(`[data-things-row="${lamp}"]`) !== null, "a kind of one thing: its own row");
		assert.deepEqual(inside(), [], "folded: none of its things");
		const moves = page.log.moves.length;
		await page.user.click(document.querySelector<HTMLElement>(FOLD)!);
		await waitFor(() => assert.deepEqual(inside(), ["Bell @1", "Gong @1"]));
		assert.equal(fold(), "true ", "open: no count");
		assert.ok(document.querySelector("[data-sheet-close]") === null, "no sheet");
		assert.deepEqual(page.log.moves.slice(moves), [], "no history step");
		await page.user.click(document.querySelector<HTMLElement>(FOLD)!);
		await waitFor(() => assert.deepEqual(inside(), []));
		assert.equal(fold(), "false 2");
		assert.deepEqual(page.errors, []);
	});

	it("keeps an open fold open as its things change", async () => {
		page = await pageStandIns({ tree: TREE, builtIns: ["things"] }, context);
		page.render(<Here workspace={team} />);
		await waitFor(() => assert.equal(fold(), "false 2"));
		await page.user.click(document.querySelector<HTMLElement>(FOLD)!);
		await waitFor(() => assert.deepEqual(inside(), ["Bell @1", "Gong @1"]));
		page.behavior.setThings(team, [
			{ thing: gong, kind: BellKind.name, name: "Gong", ticks: ["hear"] },
			{ thing: bell, kind: BellKind.name, name: "Bell", ticks: ["hear"] },
			{ thing: chime, kind: BellKind.name, name: "Chime", ticks: ["hear"] },
		]);
		await waitFor(() => assert.deepEqual(inside(), ["Bell @1", "Chime @1", "Gong @1"]));
		assert.equal(fold(), "true ");
		assert.deepEqual(page.errors, []);
	});

	it("gives each thing's row its ⋯ with tap: open, inside a fold too", async () => {
		page = await pageStandIns({ tree: TREE, builtIns: ["things"] }, context);
		page.render(<Here tap="open" workspace={team} />);
		await waitFor(() => assert.equal(fold(), "false 2"));
		await page.user.click(document.querySelector<HTMLElement>(FOLD)!);
		await waitFor(() => assert.equal(inside().length, 2));
		const mores = [...document.querySelectorAll("[data-things-row-more]")].map((more) =>
			more.getAttribute("data-things-row-more"),
		);
		assert.deepEqual(mores.sort(), [bell, gong, lamp].sort());
		assert.deepEqual(page.errors, []);
	});
});
