// A place's things grouped as its Settings face groups them (`workspace-settings.tsx`'s `KindGroups`, drawn here
// through `HereRows`, which shares it) on page stand-ins: a kind with one thing is that thing's row; one with more is a
// fold row with their count and ▾ that opens in place (▴, no count) to its things a step in, by name, with no sheet and
// no history step, and folds again on the next press; an open fold stays open as its things change live; with
// `tap: "open"` each thing's row, inside a fold too, has its ⋯. Settings' rule (the default): a thing's row opens its
// Settings face in one push, let in or not, its ⋯ its sheet with no Settings row; a row the reader isn't let in on has
// a ⋯ only where its sheet holds an action for them (Delete here, Hide here from above), none over an empty sheet (a
// fixed thing here), and loses it live with the ticks that gave the action. The browser look, both widths and the
// inherited rows: `workspace-settings.test.ts`.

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
const badge = ids.thing("badge");
const beacon = ids.thing("beacon");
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

/** Pi > Team: Team holding a lamp and a fixed badge, Pi a beacon, none of them let in on. */
const UNREAD: StandInPlace = {
	workspace: pi,
	kind: ids.kind("pi.things.pi"),
	name: "Root",
	things: [{ thing: beacon, kind: ids.kind("p4-test.beacon"), name: "Beacon", ticks: [] }],
	children: [
		{
			workspace: team,
			kind: ids.kind("p4-test.place"),
			name: "Team",
			things: [
				{ thing: lamp, kind: LAMP, name: "Lamp", ticks: [] },
				{ thing: badge, kind: ids.kind("p4-test.badge"), name: "Badge", ticks: [], fixed: true },
			],
		},
	],
};

/** The things at `workspace` (living there, as Things · N lists them; with `from: "all"` those from above too). */
function Here({
	workspace,
	tap,
	from = "here",
}: {
	readonly workspace: WorkspaceId;
	readonly tap?: "open";
	readonly from?: "here" | "all";
}) {
	const managed = useManagedThings(workspace, from === "here" ? { from } : {});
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

	it("opens a thing's Settings face from its row in one push, its sheet from its ⋯ with no Settings row", async () => {
		page = await pageStandIns({ tree: TREE, builtIns: ["things"] }, context);
		page.render(<Here workspace={team} />);
		await waitFor(() => assert.equal(fold(), "false 2"));
		await page.user.click(document.querySelector<HTMLElement>(FOLD)!);
		await waitFor(() => assert.equal(inside().length, 2));
		const moves = page.log.moves.length;
		await page.user.click(document.querySelector<HTMLElement>(`[data-things-kind-item="${gong}"]`)!);
		await waitFor(() => assert.equal(page!.log.moves.length, moves + 1));
		const [move] = page.log.moves.slice(moves);
		assert.equal(move?.kind, "push", "one push");
		assert.ok(move?.to.includes(`/t/${gong}/settings`), `to the gong's Settings face: ${move?.to}`);
		assert.ok(document.querySelector("[data-things-thing-sheet]") === null, "no sheet");
		await page.user.click(document.querySelector<HTMLElement>(`[data-things-row-more="${bell}"]`)!);
		await waitFor(() => assert.ok(document.querySelector(`[data-things-thing-sheet="${bell}"]`) !== null));
		assert.ok(document.querySelector("[data-things-row-open]") === null, "no Settings row on the sheet");
		assert.deepEqual(page.errors, []);
	});

	it("opens the Settings face of a row the reader isn't let in on too, in one push", async () => {
		page = await pageStandIns({ tree: TREE, builtIns: ["things"] }, context);
		page.render(<Here workspace={team} />);
		await waitFor(() => assert.ok(document.querySelector(`[data-things-row="${lamp}"]`) !== null));
		const moves = page.log.moves.length;
		await page.user.click(document.querySelector<HTMLElement>(`[data-things-row="${lamp}"]`)!);
		await waitFor(() => assert.equal(page!.log.moves.length, moves + 1));
		const [move] = page.log.moves.slice(moves);
		assert.equal(move?.kind, "push", "one push");
		assert.ok(move?.to.includes(`/t/${lamp}/settings`), `to the lamp's Settings face: ${move?.to}`);
		assert.ok(document.querySelector("[data-things-thing-sheet]") === null, "no sheet");
		assert.deepEqual(page.errors, []);
	});

	it("gives a row not let in on a ⋯ only where its sheet holds an action, live with the ticks", async () => {
		page = await pageStandIns({ tree: UNREAD, builtIns: ["things"] }, context);
		page.render(<Here from="all" workspace={team} />);
		await waitFor(() => assert.ok(document.querySelector(`[data-things-row-more="${beacon}"]`) !== null));
		/** The things whose rows have a ⋯. */
		const mores = () =>
			[...document.querySelectorAll("[data-things-row-more]")]
				.map((more) => more.getAttribute("data-things-row-more"))
				.sort();
		assert.ok(document.querySelector(`[data-things-row="${badge}"]`) !== null, "the fixed badge's row");
		assert.deepEqual(mores(), [beacon, lamp].sort(), "Delete here, Hide from above; no ⋯ over an empty sheet");
		await page.user.click(document.querySelector<HTMLElement>(`[data-things-row-more="${lamp}"]`)!);
		await waitFor(() => assert.ok(document.querySelector(`[data-things-row-delete="${lamp}"]`) !== null));
		await page.user.click(document.querySelector<HTMLElement>("[data-sheet-close]")!);
		await waitFor(() => assert.ok(document.querySelector("[data-things-thing-sheet]") === null));
		page.behavior.setTicks(team, ["rename"]);
		await waitFor(() => assert.deepEqual(mores(), [], "no Move, no Hide: no action, no ⋯"));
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
