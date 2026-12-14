// A place's things grouped as its Settings face groups them (`workspace-settings.tsx`'s `KindGroups`, drawn here
// through `HereRows`, which shares it) on page stand-ins: a kind with one thing is that thing's row; one with more is a
// fold row with their count and ▾ that opens in place (▴, no count) to its things a step in, by name, with no sheet and
// no history step, and folds again on the next press; an open fold stays open as its things change live; with
// `tap: "open"` each thing's row, inside a fold too, has its ⋯. Settings' rule (the default): a thing's row opens its
// Settings face in one push, let in or not, its ⋯ its sheet with no Settings row; a row the reader isn't let in on has
// a ⋯ only where its sheet holds an action for them (Delete here, Hide here from above), none over an empty sheet (a
// fixed thing here), and loses it live with the ticks that gave the action. The browser look, both widths and the
// inherited rows: `workspace-settings.test.ts`. A thing's row sheet goes with its row (moved or deleted elsewhere)
// instead of showing it as it was (page audit, things.md React 4). Pi's Start app: a pick answered after its sheet was
// closed and opened again closes nothing of the new opening (page audit, things.md React 3). A place's Archive takes
// one press while its call is out, and so does a row's Hide here (page audit round 2, things-b P4); Archive's call out
// keeps the parent, whose Move it calls, held.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	DefaultApp,
	defineFacet,
	type ManagedRow,
	Translations,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandInPlace,
	type StandInThing,
} from "@earendil-works/p4/v1/testing/page";
import { appView, HereRows, RowList, Settings, useAction, useHeld, useManagedThings } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { heldStoreOf, paramsKey } from "../../../src/api/v1/web/held-store.ts";
import { BellKind, messages } from "../../../test/plugins/hooks-probe/contract.ts";
import { HereRowsView } from "../workspace-settings.tsx";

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

const PLAIN = ids.kind("p4-test.plain");
const plan = ids.thing("plan");
const ideas = ids.thing("ideas");

/** A plain thing named `name`, read by the person. */
function thing(id: typeof plan, name: string): StandInThing {
	return { thing: id, kind: PLAIN, name, ticks: ["read"] };
}

/** Pi's things living there, as Settings groups them. */
function PiHere() {
	const managed = useManagedThings(pi);
	return managed.kind === "ready" ? <HereRowsView rows={managed.rows} workspace={pi} /> : null;
}

/** Presses what `selector` matches, once it is drawn. */
async function press(page: PageStandIns, selector: string): Promise<void> {
	await waitFor(() => assert.ok(shows(selector)));
	await page.user.click(document.querySelector(selector)!);
}

/** Whether `selector` matches something. */
function shows(selector: string): boolean {
	return document.querySelector(selector) !== null;
}

describe("Settings' things", () => {
	let page: PageStandIns;

	beforeEach(async () => {
		page = await pageStandIns(
			{
				tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root", things: [thing(plan, "Plan")] },
				builtIns: ["things"],
			},
			context,
		);
	});

	afterEach(() => page.close(context));

	it("a thing's row sheet goes with its row", async () => {
		page.render(<PiHere />);
		// Its ⋯ opens its sheet (its row opens its Settings face).
		await press(page, `[data-things-row-more="${plan}"]`);
		await waitFor(() => assert.ok(shows(`[data-things-thing-sheet="${plan}"]`)));
		// Moved away elsewhere: its row and its sheet go.
		page.behavior.setThings(pi, [thing(ideas, "Ideas")]);
		await waitFor(() => assert.ok(shows(`[data-things-row="${ideas}"]`)));
		await waitFor(() => assert.ok(!shows(`[data-things-thing-sheet="${plan}"]`), "no sheet of a thing gone"));
		assert.deepEqual(page.errors, []);
	});
});

const ALPHA = ids.view("p4-test-hooks-probe.alpha");
const BETA = ids.view("p4-test-hooks-probe.beta");

/** Two listed apps to start with. */
const apps = defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	for (const id of [ALPHA, BETA])
		appView(self, { id, title: messages.message("kindTitle"), icon: () => null, component: () => null });
});

/**
 * Pi's Settings; Ping sets the start app itself and says when its answer is in: an answer the server sent before has
 * reached the page by then.
 */
function PiSettings() {
	const held = useHeld(DefaultApp, {}, NO_READ);
	const set = held.kind === "ready" ? held.held.can.set : undefined;
	const action = useAction();
	const [pinged, setPinged] = useState(false);
	const ping = async () => {
		if (set === undefined) return;
		await action.run((ctx) => set.setApp({ app: BETA }, ctx));
		setPinged(true);
	};
	return (
		<>
			<button onClick={ping} type="button">
				Ping
			</button>
			{pinged ? <p>pinged</p> : null}
			<Settings target={{ kind: "workspace", workspace: pi }} />
		</>
	);
}

const NO_READ = [] as const;

describe("Pi's Start app", () => {
	let page: PageStandIns;
	let answer = () => {};

	beforeEach(async () => {
		const first = new Promise<void>((resolve) => {
			answer = resolve;
		});
		let calls = 0;
		page = await pageStandIns(
			{
				as: { person: ids.person("anna"), name: "Anna", owner: true },
				tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" },
				builtIns: ["things"],
				facets: [{ name: "p4-test-hooks-probe", facet: apps }],
				// The first pick waits for the test; later ones answer at once.
				answers: async ({ method }) => {
					if (method !== "setApp") return undefined;
					calls += 1;
					if (calls === 1) await first;
					return null;
				},
			},
			context,
		);
	});

	afterEach(() => page.close(context));

	it("a pick answered after Back closes nothing of the sheet opened since", async () => {
		page.render(<PiSettings />);
		await press(page, "[data-things-start-app]");
		await press(page, `[data-things-start-app-choice="${ALPHA}"]`);
		await waitFor(() => assert.ok(page.log.calls.some(({ method }) => method === "setApp")));
		page.back();
		await waitFor(() => assert.ok(!shows("[data-things-start-app-choice]")));
		await press(page, "[data-things-start-app]");
		await waitFor(() => assert.ok(shows("[data-things-start-app-choice]")));
		answer();
		// Under the open sheet: the page is inert for the person, not for the test.
		page.screen.getByRole("button", { name: "Ping", hidden: true }).click();
		await waitFor(() => assert.ok(page.screen.queryByText("pinged") !== null));
		assert.ok(shows("[data-things-start-app-choice]"), "the sheet opened since stays");
		assert.deepEqual(page.errors, []);
	});
});

/** Team's things as Settings groups them, Pi's coming down among them. */
function TeamHere() {
	const managed = useManagedThings(team);
	return managed.kind === "ready" ? <HereRowsView rows={managed.rows} workspace={team} /> : null;
}

describe("a place's Archive, a row's Hide here", () => {
	let page: PageStandIns;
	let answer = () => {};

	beforeEach(async () => {
		const archived = new Promise<void>((resolve) => {
			answer = resolve;
		});
		page = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					things: [thing(plan, "Plan")],
					children: [{ workspace: team, kind: ids.kind("p4-test.place"), name: "Team" }],
				},
				builtIns: ["things"],
				answers: async ({ method }) => {
					if (method !== "archiveWorkspace" && method !== "hideThing") return undefined;
					await archived;
					return null;
				},
			},
			context,
		);
	});

	afterEach(() => page.close(context));

	it("takes one press while its call is out", async () => {
		page.render(<Settings target={{ kind: "workspace", workspace: team }} />);
		await press(page, "[data-things-archive]");
		await page.user.click(document.querySelector("[data-things-archive]")!);
		answer();
		await waitFor(() =>
			assert.ok(document.querySelector("[data-things-archive]")?.hasAttribute("disabled") === false),
		);
		assert.equal(page.log.calls.filter(({ method }) => method === "archiveWorkspace").length, 1);
		assert.deepEqual(page.errors, []);
	});

	// Astra, ERNDL-1793 round 2: Archive ran the parent's method under the child's action, so leaving Settings with it out
	// let the page evict the parent.
	it("keeps the parent, whose Move it calls, held while Archive is out: past leaving and a drain", async () => {
		page.render(<Settings target={{ kind: "workspace", workspace: team }} />);
		await press(page, "[data-things-archive]");
		await waitFor(() => assert.ok(page.log.calls.some(({ method }) => method === "archiveWorkspace")));
		const store = heldStoreOf(page.host);
		const read = (workspace: typeof pi) => store.peek(Workspace, paramsKey({ workspace }))?.state.value.kind;
		page.render(<p>away</p>);
		// Settings' holds were given back: Team lingers.
		await waitFor(() => assert.ok(store.lingering > 0));
		store.drain();
		const after = { parent: read(pi), team: read(team) };
		answer();
		assert.deepEqual(after, { parent: "live", team: undefined }, "the parent kept, the child let go");
		assert.deepEqual(page.errors, []);
	});

	it("Hide here takes one press while its call is out", async () => {
		page.render(<TeamHere />);
		await press(page, `[data-things-row-more="${plan}"]`);
		await press(page, `[data-things-row-hide="${plan}"]`);
		await page.user.click(document.querySelector(`[data-things-row-hide="${plan}"]`)!);
		answer();
		// Hidden, the sheet closes: every call it sent was made by then.
		await waitFor(() => assert.ok(document.querySelector("[data-things-thing-sheet]") === null));
		assert.equal(page.log.calls.filter(({ method }) => method === "hideThing").length, 1);
		assert.deepEqual(page.errors, []);
	});
});
