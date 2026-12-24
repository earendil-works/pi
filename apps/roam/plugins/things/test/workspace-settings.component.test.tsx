// A place's things grouped as its Settings face groups them (`workspace-settings.tsx`'s `KindGroups`, drawn here
// through `HereRows`, which shares it) in a page: a kind with one thing is that thing's row; one with more is a
// fold row with their count and ▾ that opens in place (▴, no count) to its things a step in, by name, with no sheet and
// no history step, and folds again on the next press; an open fold stays open as its things change live; with
// `tap: "open"` each thing's row, inside a fold too, has its ⋯; a thing's row whose name another row has (ignoring
// case) ends with its kind's title. Settings' rule (the default): a thing's row opens its
// Settings face in one push, let in or not, its ⋯ its sheet with no Settings row; a row the reader isn't let in on has
// a ⋯ only where its sheet holds an action for them (Delete here, Hide here from above), none over an empty sheet (a
// fixed thing here), and goes live with the role that gave the action. The whole app's page, both widths and the
// inherited rows: `workspace-settings.test.ts`. A thing's row sheet goes with its row (moved or deleted elsewhere)
// instead of showing it as it was (page audit, things.md React 4). A place's Archive takes
// one press while its call is out, and so does a row's Hide here (page audit round 2, things-b P4); Archive's call out
// keeps the parent, whose Move it calls, held.
// roam-test: plugins test/plugins/hooks-probe test/plugins/chrome-kinds test/plugins/fixed-probe

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type ManagedRow, Workspace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { HereRows, RowList, Settings, useManagedThings } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { heldProbe } from "../../../test/held-probe.ts";
import { TagKind } from "../../../test/plugins/chrome-kinds/contract.ts";
import { HelpersKind } from "../../../test/plugins/fixed-probe/contract.ts";
import { BellKind } from "../../../test/plugins/hooks-probe/contract.ts";
import { absent, BY, gone, present, worldPage } from "../../../test/world-page.tsx";
import { HereRowsView } from "../workspace-settings.tsx";

/** Team holding two bells and a lamp its Editor, the reader, isn't let in on. */
const bells = () =>
	worldPage({ builtIns: ["things"] }, async ({ team, thing, role }) => {
		const gong = await thing(BellKind, "Gong");
		const bell = await thing(BellKind, "Bell");
		const lamp = await thing(TagKind, "Lamp");
		await role(team, "none", { thing: lamp });
		return { gong, bell, lamp };
	});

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

/** The things whose rows have a ⋯, by id. */
const mores = () =>
	[...document.querySelectorAll("[data-things-row-more]")]
		.map((more) => more.getAttribute("data-things-row-more"))
		.sort();

/** Draws Team's things living there and folds the bells open. */
async function unfolded(page: ComponentPage): Promise<void> {
	await waitFor(() => assert.equal(fold(), "false 2"));
	await page.loaded();
	await page.user.click(await present(FOLD));
	await waitFor(() => assert.deepEqual(inside(), ["Bell @1", "Gong @1"]));
}

describe("a place's things fold by kind in place", () => {
	it("folds a kind of several open in place, a step in and by name, with no sheet and no history step", async () => {
		const { page, lamp } = await bells();
		page.render(<Here workspace={page.team} />);
		await waitFor(() => assert.equal(fold(), "false 2"));
		await page.loaded();
		assert.ok(!absent(`[data-things-row="${lamp}"]`), "a kind of one thing: its own row");
		assert.deepEqual(inside(), [], "folded: none of its things");
		const moves = page.moves.length;
		await page.user.click(await present(FOLD));
		await waitFor(() => assert.deepEqual(inside(), ["Bell @1", "Gong @1"]));
		assert.equal(fold(), "true ", "open: no count");
		assert.ok(absent("[data-sheet-close]"), "no sheet");
		assert.deepEqual(page.moves.slice(moves), [], "no history step");
		await page.user.click(await present(FOLD));
		await waitFor(() => assert.deepEqual(inside(), []));
		assert.equal(fold(), "false 2");
	});

	it("keeps an open fold open as its things change", async () => {
		const { page } = await bells();
		page.render(<Here workspace={page.team} />);
		await unfolded(page);
		await page.make(BellKind, { name: "Chime" });
		await waitFor(() => assert.deepEqual(inside(), ["Bell @1", "Chime @1", "Gong @1"]));
		assert.equal(fold(), "true ");
	});

	it("opens a thing's Settings face from its row in one push, its sheet from its ⋯ with no Settings row", async () => {
		const { page, gong, bell } = await bells();
		page.render(<Here workspace={page.team} />);
		await unfolded(page);
		const moves = page.moves.length;
		await page.user.click(await present(`[data-things-kind-item="${gong}"]`));
		await waitFor(() => assert.equal(page.moves.length, moves + 1));
		const [move] = page.moves.slice(moves);
		assert.equal(move?.kind, "push", "one push");
		assert.ok(move?.to.includes(`/t/${gong}/settings`), `to the gong's Settings face: ${move?.to}`);
		assert.ok(absent("[data-things-thing-sheet]"), "no sheet");
		await page.user.click(await present(`[data-things-row-more="${bell}"]`));
		await present(`[data-things-thing-sheet="${bell}"]`);
		assert.ok(absent("[data-things-row-open]"), "no Settings row on the sheet");
	});

	it("opens the Settings face of a row the reader isn't let in on too, in one push", async () => {
		const { page, lamp } = await bells();
		page.render(<Here workspace={page.team} />);
		const row = await present(`[data-things-row="${lamp}"]`);
		await page.loaded();
		const moves = page.moves.length;
		await page.user.click(row);
		await waitFor(() => assert.equal(page.moves.length, moves + 1));
		const [move] = page.moves.slice(moves);
		assert.equal(move?.kind, "push", "one push");
		assert.ok(move?.to.includes(`/t/${lamp}/settings`), `to the lamp's Settings face: ${move?.to}`);
		assert.ok(absent("[data-things-thing-sheet]"), "no sheet");
	});

	it("gives a row not let in on a ⋯ only where its sheet holds an action, live with the ticks", async () => {
		// An Editor of Team and of Pi (no Admin: a None row shuts none out), let in on none of these: Team's lamp, Pi's
		// beacon, and Pi's fixed helpers, which only agents are.
		const { page, unread } = await worldPage(
			{ as: "editor", builtIns: ["things"] },
			async ({ pi, team, things, thing, role }) => {
				await role(pi, "editor");
				const lamp = await thing(TagKind, "Lamp");
				await role(team, "none", { thing: lamp });
				const beacon = await thing(DocumentKind, "Beacon", pi);
				await role(pi, "none", { thing: beacon });
				const helpers = (await things.placesIn(pi)).find(({ kind }) => kind === HelpersKind.name)!.thing;
				return { unread: { lamp, beacon, helpers } };
			},
		);
		const { lamp, beacon, helpers } = unread;
		/** Which of them have a ⋯. */
		const acts = () => Object.entries(unread).flatMap(([name, id]) => (mores().includes(id) ? [name] : []));
		page.render(<Here from="all" workspace={page.team} />);
		await present(`[data-things-row="${beacon}"]`);
		await page.loaded();
		assert.deepEqual(acts(), ["lamp", "beacon", "helpers"], "Delete here, Hide from above");
		for (const [id, action] of [
			[lamp, "delete"],
			[beacon, "hide"],
		] as const) {
			await page.user.click(await present(`[data-things-row-more="${id}"]`));
			await present(`[data-things-row-${action}="${id}"]`);
			assert.ok(absent("[data-things-row-rename]"), "not let in: no Rename");
			await page.user.click(await present("[data-sheet-close]"));
			await gone("[data-things-thing-sheet]");
		}
		const inPi = async (role: "participant" | "admin") => {
			const party = { kind: "person", person: page.person } as const;
			await page.things.setRole({ workspace: page.pi, party, role, source: BY, by: BY });
		};
		await inPi("participant");
		await page.setRole("participant");
		await waitFor(() => assert.deepEqual(acts(), [], "no Move, no Hide: no action, no ⋯"));
		// At Pi, where who shares them sees them, the helpers are fixed: nothing to do with them.
		await inPi("admin");
		page.render(<Here workspace={page.pi} />);
		await present(`[data-things-row="${helpers}"]`);
		await page.loaded();
		assert.ok(!mores().includes(helpers), "no ⋯ over an empty sheet");
	});

	it("gives each thing's row its ⋯ with tap: open, inside a fold too", async () => {
		const { page, gong, bell, lamp } = await bells();
		page.render(<Here tap="open" workspace={page.team} />);
		await unfolded(page);
		assert.deepEqual(mores(), [bell, gong, lamp].sort());
	});
});

/** Pi's or Team's things living there or coming down, as Settings groups them. */
function Grouped({ workspace }: { readonly workspace: WorkspaceId }) {
	const managed = useManagedThings(workspace);
	return managed.kind === "ready" ? <HereRowsView rows={managed.rows} workspace={workspace} /> : null;
}

/** Presses what `selector` matches, once it is drawn. */
async function press(page: ComponentPage, selector: string): Promise<void> {
	await page.user.click(await present(selector));
}

/** Presses the mouse in the middle of the row `selector` matches, also while it is disabled: nothing else is there. */
async function pressAgain(page: ComponentPage, selector: string): Promise<void> {
	const row = await present(selector);
	await page.user.mouse.move(row);
	const { left, top, width, height } = row.getBoundingClientRect();
	const under = document.elementFromPoint(left + width / 2, top + height / 2);
	assert.ok(under !== null && row.contains(under), `the press is on ${selector}`);
	await page.user.mouse.down();
	await page.user.mouse.up();
}

describe("Settings' things", () => {
	it("a thing's row sheet goes with its row", async () => {
		const { page, plan, beside } = await worldPage({ builtIns: ["things"] }, async ({ thing, place }) => ({
			plan: await thing(DocumentKind, "Plan"),
			beside: await place("Beside"),
		}));
		page.render(<Grouped workspace={page.team} />);
		await present(`[data-things-row-more="${plan}"]`);
		await page.loaded();
		// Its ⋯ opens its sheet (its row opens its Settings face).
		await press(page, `[data-things-row-more="${plan}"]`);
		await present(`[data-things-thing-sheet="${plan}"]`);
		// Moved away elsewhere: its row and its sheet go.
		await page.things.move({ thing: plan, from: page.team, workspace: beside });
		const ideas = await page.make(DocumentKind, { name: "Ideas" });
		await present(`[data-things-row="${ideas}"]`);
		await gone(`[data-things-thing-sheet="${plan}"]`);
	});
});

describe("Settings' rows sharing a name", () => {
	it("end with their kind's title where another row has the name, ignoring case", async () => {
		const { page, plan, notes, lamp } = await worldPage(
			// The document's page facet (its kind's title), with the registries it contributes to.
			{ builtIns: ["things", "markdown-documents", "mentions", "transcript", "preferences"] },
			async ({ thing }) => ({
				plan: await thing(BellKind, "plan"),
				notes: await thing(DocumentKind, "Plan"),
				lamp: await thing(TagKind, "Ideas"),
			}),
		);
		page.render(<Grouped workspace={page.team} />);
		/** Row `id`'s text: its name, then what its end shows. */
		const text = (id: string) => document.querySelector(`[data-things-row="${id}"]`)?.textContent ?? "";
		await waitFor(() => assert.equal(text(notes), "PlanDocument"));
		assert.equal(text(plan), "planA thing", "the other one too, though they differ only in case");
		assert.equal(text(lamp), "Ideas", "a name no other row has: no kind");
	});
});

describe("a place's Archive, a row's Hide here", () => {
	/** Team below Pi with Pi's Plan, for the owner. */
	const below = () =>
		worldPage({ as: "owner", builtIns: ["things"] }, async ({ pi, thing }) => ({
			plan: await thing(DocumentKind, "Plan", pi),
		}));

	/** Whether Team is archived. */
	const archived = async (page: ComponentPage) => {
		const team = await page.things.workspace(page.team);
		assert.ok(team !== undefined, "Team is there still");
		return team.archivedAt !== 0;
	};

	/** The calls of `method` the page made. */
	const calls = (page: ComponentPage, method: string) => page.calls.log.filter((call) => call.method === method);

	it("takes one press while its call is out", async () => {
		const { page } = await below();
		page.render(<Settings target={{ kind: "workspace", workspace: page.team }} />);
		await present("[data-things-archive]");
		await page.loaded();
		const archive = page.calls.hold(Workspace, "archiveWorkspace");
		await press(page, "[data-things-archive]");
		await archive.made;
		await pressAgain(page, "[data-things-archive]");
		// Refused: the row takes a press again.
		archive.refuse(new Error("not now"));
		await present("[data-things-archive]:not([disabled])");
		assert.equal(calls(page, "archiveWorkspace").length, 1);
		// Archived: the place is no more to be archived, its face gone with it.
		await press(page, "[data-things-archive]");
		await gone("[data-things-archive]");
		assert.equal(calls(page, "archiveWorkspace").length, 2);
		assert.ok(await archived(page), "archived");
	});

	// Astra, ERNDL-1793 round 2: Archive ran the parent's method under the child's action, so leaving Settings with it out
	// let the page evict the parent.
	it("keeps the parent, whose Move it calls, held while Archive is out: past leaving and a drain", async () => {
		const { page } = await below();
		page.render(<Settings target={{ kind: "workspace", workspace: page.team }} />);
		await present("[data-things-archive]");
		await page.loaded();
		const archive = page.calls.hold(Workspace, "archiveWorkspace");
		await press(page, "[data-things-archive]");
		await archive.made;
		const held = heldProbe(page.host);
		page.render(<p>away</p>);
		// Settings' holds were given back: Team lingers.
		await waitFor(() => assert.ok(held.lingering > 0));
		held.drain();
		const after = {
			parent: held.state(Workspace, { workspace: page.pi }),
			team: held.state(Workspace, { workspace: page.team }),
		};
		archive.release();
		assert.deepEqual(after, { parent: "live", team: undefined }, "the parent kept, the child let go");
		await waitFor(async () => assert.ok(await archived(page), "archived"));
	});

	it("Hide here takes one press while its call is out", async () => {
		const { page, plan } = await below();
		page.render(<Grouped workspace={page.team} />);
		await present(`[data-things-row-more="${plan}"]`);
		await page.loaded();
		await press(page, `[data-things-row-more="${plan}"]`);
		const hide = page.calls.hold(Workspace, "hideThing");
		await press(page, `[data-things-row-hide="${plan}"]`);
		await hide.made;
		await pressAgain(page, `[data-things-row-hide="${plan}"]`);
		hide.release();
		// Hidden, the sheet closes: every call it sent was made by then.
		await gone("[data-things-thing-sheet]");
		assert.equal(calls(page, "hideThing").length, 1);
	});
});
