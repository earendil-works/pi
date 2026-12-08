// The coding rail's model (`rail-model.ts`) over its fixtures (`fixtures/rail.ts`): levels (places by name, sessions
// newest first; the root only with the tree hidden), things (here, then from above, each by name; the hidden ones
// apart; loading), sections (by `order`, ties in plugin order; Places left out with the tree hidden), the switches,
// folds, looks, links under Opens with and their `href` under the link base (the base's `appOfMove` over the row's
// levels: a place opening with another app links there with its icon, the rows below it too, a nested place opening
// with the coding app again links back, a view Opens with and an unregistered app give the coding app, the walk stops
// at the rail's root; picked from the switcher (`?pick=`), every row stays in the coding app, linked at once, no level
// read; the icon read as the link is), the menu table row by row (each item offered and not by its tick, Hide never on
// a shown override thing, Show on a hidden one, nothing on an inert row, the root's own items, the plugins' items by
// order and `appliesTo`), `newIn` and `settingsOf`, the blank rail, and its caches letting go of what the frame lets go
// of (GC).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import { collected } from "../../../test/until.ts";
import type { RailRow } from "../contract.web.ts";
import { APPS, BOARD_ROWS, KINDS, level, PINNED, RAIL, railFixtures, SEND_TO_BOARD } from "../fixtures/rail.ts";
import { type HeldLevel, type RailInputs, type RailModel, railModelOf } from "../rail-model.ts";

/** `?pick=` of the coding app: picked from the switcher. */
const PICKED = { kind: "pick", app: APPS.coding } as const;

/** The model of a fixture's inputs, changed by `over`. */
function modelOf(name: keyof typeof railFixtures, over: Partial<RailInputs> = {}): RailModel {
	return railModelOf({ ...railFixtures[name]().inputs, ...over });
}

/** A level's rows' ids, places then sessions. */
function idsOf(model: RailModel, workspace: WorkspaceId): readonly string[] {
	const level = model.level(workspace)!;
	return [...level.places, ...level.sessions].map((row) => (row.kind === "workspace" ? row.workspace : row.thing));
}

/** The row of `workspace` at `level`. */
function rowAt(model: RailModel, at: WorkspaceId, workspace: WorkspaceId): RailRow {
	const level = model.level(at)!;
	return [...level.places, ...level.sessions].find((row) => row.kind === "workspace" && row.workspace === workspace)!;
}

/** A menu's item ids (ready), or "loading". */
function menuOf(model: RailModel, row: RailRow): readonly string[] | "loading" {
	const menu = model.menu(row);
	return menu.kind === "loading" ? "loading" : menu.items.map((item) => item.id);
}

describe("the rail model's levels", () => {
	it("lists places by name, then sessions newest first; an empty root has none", () => {
		const model = modelOf("tree");
		assert.deepEqual(idsOf(model, RAIL.pi), [RAIL.experiments, RAIL.project, RAIL.webshop]);
		assert.deepEqual(idsOf(model, RAIL.project), [RAIL.fixDeploy, RAIL.rateLimit]);
		assert.deepEqual(idsOf(modelOf("empty"), RAIL.pi), []);
		assert.equal(modelOf("tree").level(RAIL.webshop)?.places.length, 0);
	});

	it("keeps a level's rows the same objects while its held level is (the views memoize on them)", () => {
		const fixture = railFixtures.tree();
		const first = railModelOf(fixture.inputs).level(RAIL.project);
		const second = railModelOf({ ...fixture.inputs, selected: RAIL.fixDeploy }).level(RAIL.project);
		assert.equal(first, second);
	});

	it("many rows and long names stay rows", () => {
		assert.equal(idsOf(modelOf("manyRows"), RAIL.pi).length, 40);
		assert.equal(idsOf(modelOf("manyRows"), RAIL.pi)[0], "ws-s39");
		assert.equal(modelOf("longNames").level(RAIL.pi)!.places[0]!.name.length > 60, true);
	});

	it("answers only the root while the tree is hidden", () => {
		const model = modelOf("treeHidden");
		assert.notEqual(model.level(RAIL.pi), undefined);
		assert.equal(model.level(RAIL.project), undefined);
	});

	it("an inert way in: its rows named, folding nothing, no menu", () => {
		const model = modelOf("inert");
		const way = rowAt(model, RAIL.pi, RAIL.project);
		assert.equal(way.kind === "workspace" && way.presence.kind, "inert");
		assert.equal(model.folds(way), false);
		assert.deepEqual(menuOf(model, way), []);
		assert.equal(model.newIn(way), false);
		assert.equal(model.settingsOf(way), undefined);
	});
});

describe("the rail model's things", () => {
	it("lists things here, then from above, by name; the hidden ones apart", () => {
		const things = modelOf("things").level(RAIL.project)!.things;
		assert.equal(things?.kind, "ready");
		if (things?.kind !== "ready") return;
		const ids = (rows: readonly RailRow[]) => rows.map((row) => (row.kind === "thing" ? row.thing : ""));
		assert.deepEqual(ids(things.here), [RAIL.defaults, RAIL.plan]);
		assert.deepEqual(ids(things.above), [RAIL.anthropic, RAIL.tools]);
		assert.deepEqual(ids(things.hidden), [RAIL.hiddenNotes]);
	});

	it("loading while the listing isn't in; none with things off or the tree hidden", () => {
		assert.deepEqual(modelOf("thingsLoading").level(RAIL.project)!.things, { kind: "loading" });
		assert.equal(modelOf("tree").level(RAIL.project)!.things, undefined);
		assert.equal(modelOf("treeHidden").level(RAIL.pi)!.things, undefined);
	});

	it("a session folds only with things on, and lists its things", () => {
		const off = modelOf("tree");
		assert.equal(off.folds(rowAt(off, RAIL.project, RAIL.fixDeploy)), false);
		assert.equal(off.folds(rowAt(off, RAIL.pi, RAIL.project)), true);
		const on = modelOf("things");
		assert.equal(on.folds(rowAt(on, RAIL.project, RAIL.fixDeploy)), true);
		const own = on.level(RAIL.fixDeploy)!.things;
		assert.equal(own?.kind === "ready" && own.here[0]?.kind === "thing" && own.here[0].fixed, true);
	});
});

describe("the rail model's sections and switches", () => {
	it("keeps the registry's order; Places goes with the tree, its things switch with it", () => {
		assert.deepEqual(
			modelOf("pluginSection").sections.map((section) => section.id),
			["p4.coding.active", PINNED.id, "p4.coding.places"],
		);
		assert.deepEqual(
			modelOf("treeHidden").sections.map((section) => section.id),
			["p4.coding.active", PINNED.id],
		);
		assert.deepEqual(
			modelOf("treeHiddenAlone").sections.map((section) => section.id),
			["p4.coding.active"],
		);
		assert.deepEqual(modelOf("noSections").sections, []);
	});

	it("is blank only with the tree hidden and no plugin's section to take the rail", () => {
		assert.equal(modelOf("treeHiddenAlone").blank, true);
		assert.equal(modelOf("treeHidden").blank, false);
		assert.equal(modelOf("tree").blank, false);
		assert.equal(modelOf("noSections").blank, false);
	});

	it("turns the switches through its call", () => {
		const fixture = railFixtures.tree();
		const model = railModelOf(fixture.inputs);
		model.setShowThings(true);
		model.setShowTree(false);
		assert.deepEqual(fixture.calls, [
			{ act: "setSwitches", arg: { showTree: true, showThings: true } },
			{ act: "setSwitches", arg: { showTree: false, showThings: false } },
		]);
	});
});

describe("the rail model's looks", () => {
	it("a kind's CodingRailRows look, else its own icon; a plugin's kind look too", () => {
		const model = modelOf("pluginSection");
		assert.equal(model.look(rowAt(model, RAIL.project, RAIL.fixDeploy)).icon.kind, "row");
		assert.notEqual(model.look(rowAt(model, RAIL.project, RAIL.fixDeploy)).Line, undefined);
		assert.equal(model.look(rowAt(model, RAIL.pi, RAIL.project)).icon.kind, "kind");
		const board: RailRow = { ...rowAt(model, RAIL.pi, RAIL.webshop), workspaceKind: KINDS.board } as RailRow;
		assert.equal(model.look(board).icon.kind, "row");
		assert.equal(BOARD_ROWS.kind, KINDS.board);
	});
});

describe("the rail model's links under Opens with", () => {
	const model = modelOf("tree");
	const experiments = rowAt(model, RAIL.pi, RAIL.experiments);

	it("gives each link its href under the link base, and none while the link isn't known", () => {
		const based = modelOf("tree", { linkHref: (path) => `https://shell.test/pi${path}` });
		const row = rowAt(based, RAIL.pi, RAIL.experiments);
		assert.equal(based.linkOf(row), `https://shell.test/pi${based.hrefOf(row)}`, "a row's href under the link base");
		const levels = new Map(railFixtures.tree().inputs.levels);
		levels.delete(RAIL.experiments);
		const coming = modelOf("tree", { levels, linkHref: (path) => `https://shell.test/pi${path}` });
		assert.equal(coming.linkOf(rowAt(coming, RAIL.pi, RAIL.experiments)), undefined);
	});

	// Astra, 4b round 1: a level whose own Workspace wasn't in yet read as opening with nothing.
	it("gives no link while a held level on the way isn't known, nor one the tree is about to hold", () => {
		const fixture = railFixtures.tree();
		const levels = new Map(fixture.inputs.levels);
		levels.set(RAIL.experiments, { ...levels.get(RAIL.experiments)!, opensWith: undefined });
		const loading = railModelOf({ ...fixture.inputs, levels });
		assert.equal(loading.hrefOf(rowAt(loading, RAIL.pi, RAIL.experiments)), undefined);
		assert.equal(menuOf(loading, rowAt(loading, RAIL.pi, RAIL.experiments)), "loading");
		levels.delete(RAIL.experiments);
		const coming = railModelOf({ ...fixture.inputs, levels });
		assert.equal(coming.hrefOf(rowAt(coming, RAIL.pi, RAIL.experiments)), undefined);
		// The tree hidden holds no level but the root: a plugin's row links as the rail knows it.
		const hidden = railModelOf({ ...fixture.inputs, levels, switches: { showTree: false, showThings: false } });
		assert.ok(hidden.hrefOf(experiments)?.endsWith("?app=p4.coding.app"));
	});

	// Astra, 4b round 1 recheck: a thing in a session the tree lists but never holds while folded waited for it.
	it("passes a session on a thing's path the tree doesn't hold: the link names the app above it", () => {
		const thingIn = (path: readonly WorkspaceId[]): RailRow => ({
			kind: "thing",
			workspace: path.at(-1)!,
			thing: "th-pinned" as ThingId,
			thingKind: KINDS.notes,
			name: "Pinned",
			from: null,
			letIn: true,
			fixed: false,
			hidden: false,
			path,
		});
		assert.equal(
			model.hrefOf(thingIn([RAIL.pi, RAIL.project, RAIL.fixDeploy])),
			`/w/${RAIL.pi}/${RAIL.project}/${RAIL.fixDeploy}/t/th-pinned?app=${APPS.coding}`,
		);
		const board = thingIn([RAIL.pi, RAIL.experiments, "ws-board-work" as WorkspaceId]);
		assert.equal(
			model.hrefOf(board),
			`/w/${RAIL.pi}/${RAIL.experiments}/ws-board-work/t/th-pinned?app=${APPS.board}`,
		);
	});

	it("a place opening with Board links there, with its icon", () => {
		assert.equal(model.hrefOf(experiments), `/w/${RAIL.pi}/${RAIL.experiments}?app=${APPS.board}`);
		assert.deepEqual(model.opensIn(experiments)?.own, true);
	});

	it("a session below it opens in Board too, without the icon", () => {
		const board =
			model.level(RAIL.experiments) === undefined ? undefined : model.level(RAIL.experiments)!.sessions[0];
		const below: RailRow = board ?? {
			kind: "workspace",
			workspace: "ws-board-work" as WorkspaceId,
			workspaceKind: KINDS.session,
			name: "Board work",
			path: [RAIL.pi, RAIL.experiments, "ws-board-work" as WorkspaceId],
			presence: { kind: "inert" },
		};
		assert.equal(model.hrefOf(below), `/w/${RAIL.pi}/${RAIL.experiments}/ws-board-work?app=${APPS.board}`);
		assert.equal(model.opensIn(below)?.own, false);
	});

	it("a nested place opening with the coding app again links back into it, and its rows too", () => {
		const nested = "ws-nested" as WorkspaceId;
		const fixture = railFixtures.tree();
		const levels = new Map(fixture.inputs.levels);
		levels.set(
			nested,
			level(nested, [RAIL.pi, RAIL.experiments, nested], {
				opensWith: { kind: "app", app: APPS.coding },
				children: [],
			}),
		);
		const inner = railModelOf({ ...fixture.inputs, levels });
		const row: RailRow = {
			kind: "workspace",
			workspace: "ws-deep" as WorkspaceId,
			workspaceKind: KINDS.session,
			name: "Deep",
			path: [RAIL.pi, RAIL.experiments, nested, "ws-deep" as WorkspaceId],
			presence: { kind: "inert" },
		};
		assert.ok(inner.hrefOf(row)?.endsWith("?app=p4.coding.app"));
		assert.equal(inner.opensIn(row), undefined);
	});

	it("a place opening with a view, or naming an unregistered app, gives the coding app", () => {
		for (const opensWith of [
			{ kind: "view", view: "p4.notes.notes" },
			{ kind: "app", app: "gone.app" },
		] as const) {
			const fixture = railFixtures.tree();
			const levels = new Map(fixture.inputs.levels);
			levels.set(RAIL.experiments, { ...levels.get(RAIL.experiments)!, opensWith: opensWith as never });
			const other = railModelOf({ ...fixture.inputs, levels });
			assert.ok(other.hrefOf(experiments)?.endsWith("?app=p4.coding.app"), JSON.stringify(opensWith));
			assert.equal(other.opensIn(experiments), undefined);
		}
	});

	it("the walk stops at the rail's root: an app named above it isn't read", () => {
		const fixture = railFixtures.tree();
		const levels = new Map(fixture.inputs.levels);
		levels.set(RAIL.project, { ...levels.get(RAIL.project)!, opensWith: { kind: "app", app: APPS.board } });
		levels.set("above" as WorkspaceId, level("above" as WorkspaceId, ["above" as WorkspaceId], { opensWith: null }));
		const rooted = railModelOf({ ...fixture.inputs, levels, root: RAIL.project });
		const row = rowAt(rooted, RAIL.project, RAIL.fixDeploy);
		// The root names Board itself here: the walk reads the root, never above it.
		assert.ok(rooted.hrefOf(row)?.endsWith(`?app=${APPS.board}`));
		const piBoard = new Map(fixture.inputs.levels);
		piBoard.set(RAIL.pi, { ...piBoard.get(RAIL.pi)!, opensWith: { kind: "app", app: APPS.board } });
		const below = railModelOf({ ...fixture.inputs, levels: piBoard, root: RAIL.project });
		assert.ok(below.hrefOf(rowAt(below, RAIL.project, RAIL.fixDeploy))?.endsWith("?app=p4.coding.app"));
	});

	// ERNDL-1550: an app picked from the switcher stays until another is picked, every move keeping `?pick=`.
	it("picked from the switcher (`?pick=`), every row links in the coding app picked, no row's icon", () => {
		const picked = modelOf("tree", { choice: PICKED });
		const experiments = rowAt(picked, RAIL.pi, RAIL.experiments);
		assert.equal(picked.hrefOf(experiments), `/w/${RAIL.pi}/${RAIL.experiments}?pick=${APPS.coding}`);
		assert.equal(picked.opensIn(experiments), undefined);
		assert.equal(picked.settingsOf(experiments), `/w/${RAIL.pi}/${RAIL.experiments}/-/~settings?pick=${APPS.coding}`);
	});

	// Astra, ERNDL-1550 round 1: a pick's links waited for levels that can't change them.
	it("picked, a row links at once while its own level loads", () => {
		const { inputs } = railFixtures.tree();
		const levels = new Map(inputs.levels);
		levels.set(RAIL.experiments, { ...levels.get(RAIL.experiments)!, opensWith: undefined });
		const picked = railModelOf({ ...inputs, choice: PICKED, levels });
		const row = rowAt(picked, RAIL.pi, RAIL.experiments);
		assert.equal(picked.hrefOf(row), `/w/${RAIL.pi}/${RAIL.experiments}?pick=${APPS.coding}`);
	});

	it("picked, a row's link and icon read no level", () => {
		const { inputs } = railFixtures.tree();
		let reads = 0;
		class CountedLevels extends Map<WorkspaceId, HeldLevel> {
			override get(key: WorkspaceId) {
				reads++;
				return super.get(key);
			}
		}
		const picked = railModelOf({ ...inputs, choice: PICKED, levels: new CountedLevels(inputs.levels) });
		const row = rowAt(picked, RAIL.pi, RAIL.experiments);
		reads = 0;
		assert.equal(picked.hrefOf(row), `/w/${RAIL.pi}/${RAIL.experiments}?pick=${APPS.coding}`);
		assert.equal(picked.opensIn(row), undefined);
		assert.equal(reads, 0);
	});

	// Opus, ERNDL-1550 round 1: the icon read the tree's levels only, the link the open menu's too.
	it("a row held only for its open menu draws its own Opens with's icon, as its link names that app", () => {
		const fixture = railFixtures.tree();
		const levels = new Map(fixture.inputs.levels);
		const held = levels.get(RAIL.experiments)!;
		levels.delete(RAIL.experiments);
		const menu = railModelOf({ ...fixture.inputs, levels, menuLevels: new Map([[RAIL.experiments, held]]) });
		const row = rowAt(menu, RAIL.pi, RAIL.experiments);
		assert.equal(menu.hrefOf(row), `/w/${RAIL.pi}/${RAIL.experiments}?app=${APPS.board}`);
		assert.equal(menu.opensIn(row)?.own, true);
	});

	it("a thing the reader only manages opens its Settings face; one let in opens in the app", () => {
		const managed = modelOf("managedRow");
		const things = managed.level(RAIL.project)!.things;
		assert.equal(things?.kind, "ready");
		if (things?.kind !== "ready") return;
		assert.equal(managed.hrefOf(things.here[0]!), `/w/${RAIL.pi}/${RAIL.project}/t/${RAIL.plan}/settings`);
		const open = modelOf("things").level(RAIL.project)!.things;
		if (open?.kind !== "ready") return;
		assert.equal(
			modelOf("things").hrefOf(open.here[1]!),
			`/w/${RAIL.pi}/${RAIL.project}/t/${RAIL.plan}?app=p4.coding.app`,
		);
	});
});

describe("the rail model's menus", () => {
	const all = [
		"p4.coding.open",
		"p4.coding.new",
		"p4.coding.settings",
		"p4.coding.rename",
		"p4.coding.copy-link",
		"p4.coding.share",
		"p4.coding.move",
		"p4.coding.archive",
		"p4.coding.remove",
	];

	it("a place with every tick: every base item, by order", () => {
		const model = modelOf("tree");
		assert.deepEqual(menuOf(model, rowAt(model, RAIL.pi, RAIL.project)), all);
	});

	it("each item by its tick: own Rename, Share; the parent's Move for Move, Archive, Remove; New by makes", () => {
		const fixture = railFixtures.tree();
		const levels = new Map(fixture.inputs.levels);
		levels.set(RAIL.project, {
			...levels.get(RAIL.project)!,
			makes: [],
			may: { rename: false, move: true, hide: true, share: false },
		});
		levels.set(RAIL.pi, { ...levels.get(RAIL.pi)!, may: { rename: true, move: false, hide: true, share: true } });
		const model = railModelOf({ ...fixture.inputs, levels });
		assert.deepEqual(menuOf(model, rowAt(model, RAIL.pi, RAIL.project)), [
			"p4.coding.open",
			"p4.coding.settings",
			"p4.coding.copy-link",
		]);
	});

	it("a session waits for its own Workspace (held while its menu is open), then answers", () => {
		const fixture = railFixtures.tree();
		const model = railModelOf(fixture.inputs);
		const row = rowAt(model, RAIL.project, RAIL.fixDeploy);
		assert.equal(menuOf(model, row), "loading");
		model.openMenu(row);
		assert.deepEqual(fixture.calls, [{ act: "openMenu", arg: row }]);
		const held = level(RAIL.fixDeploy, [RAIL.pi, RAIL.project, RAIL.fixDeploy], { kind: KINDS.session, makes: [] });
		const open = railModelOf({ ...fixture.inputs, menuLevels: new Map([[RAIL.fixDeploy, held]]) });
		assert.deepEqual(menuOf(open, row), [
			"p4.coding.open",
			"p4.coding.settings",
			"p4.coding.rename",
			"p4.coding.copy-link",
			"p4.coding.share",
			"p4.coding.move",
			"p4.coding.archive",
			"p4.coding.remove",
		]);
	});

	it("the root: Open, New, Settings, Rename, Copy link only", () => {
		const model = modelOf("tree");
		const root: RailRow = {
			kind: "workspace",
			workspace: RAIL.pi,
			workspaceKind: "p4.things.pi" as never,
			name: "Pi",
			path: [RAIL.pi],
			presence: { kind: "present", touchedAt: 0 as never, attention: "none", summary: null, marks: {} },
		};
		assert.deepEqual(menuOf(model, root), [
			"p4.coding.open",
			"p4.coding.new",
			"p4.coding.settings",
			"p4.coding.rename",
			"p4.coding.copy-link",
		]);
	});

	// Opus, 4b round 1: with the kinds view not held (things off), every kind read as not override and Hide came.
	it("a thing from above waits for the kinds before it offers Hide; a hidden one doesn't", () => {
		const fixture = railFixtures.things();
		const model = railModelOf({ ...fixture.inputs, isOverride: () => undefined });
		const things = model.level(RAIL.project)!.things;
		if (things?.kind !== "ready") assert.fail("things not ready");
		assert.equal(menuOf(model, things.above[0]!), "loading");
		assert.notEqual(menuOf(model, things.hidden[0]!), "loading");
	});

	// Opus and Astra, 4b round 1: a row the tree doesn't hold reads the ticks the menu holds for it.
	it("a thing row of a level only the menu holds has its items", () => {
		const fixture = railFixtures.things();
		const levels = new Map(fixture.inputs.levels);
		const project = levels.get(RAIL.project)!;
		levels.delete(RAIL.project);
		const before = railModelOf(fixture.inputs).level(RAIL.project)!.things;
		if (before?.kind !== "ready") assert.fail("things not ready");
		const row = before.here[1]!;
		assert.equal(menuOf(railModelOf({ ...fixture.inputs, levels }), row), "loading");
		const held = railModelOf({ ...fixture.inputs, levels, menuLevels: new Map([[RAIL.project, project]]) });
		assert.ok(menuOf(held, row).includes("p4.coding.rename"));
	});

	it("things: Rename, Share, Move, Remove living here; Hide from above, never on a shown override thing; Show on a hidden one", () => {
		const model = modelOf("things");
		const things = model.level(RAIL.project)!.things;
		if (things?.kind !== "ready") assert.fail("things not ready");
		const [defaults, plan] = things.here;
		const [anthropic, tools] = things.above;
		const [hidden] = things.hidden;
		assert.deepEqual(menuOf(model, plan!), [
			"p4.coding.open",
			"p4.coding.settings",
			"p4.coding.rename",
			"p4.coding.copy-link",
			"p4.coding.share",
			"p4.coding.move",
			"p4.coding.remove",
		]);
		// A fixed one: no Move, no Remove.
		assert.deepEqual(menuOf(model, defaults!), [
			"p4.coding.open",
			"p4.coding.settings",
			"p4.coding.rename",
			"p4.coding.copy-link",
			"p4.coding.share",
		]);
		assert.deepEqual(menuOf(model, anthropic!), [
			"p4.coding.open",
			"p4.coding.settings",
			"p4.coding.copy-link",
			"p4.coding.hide",
		]);
		assert.deepEqual(menuOf(model, tools!), ["p4.coding.open", "p4.coding.settings", "p4.coding.copy-link"]);
		const show = model.menu(hidden!);
		assert.equal(show.kind === "ready" && show.items.find((item) => item.id === "p4.coding.hide")?.title.key, "show");
	});

	it("a thing the reader only manages is never moved, still removed", () => {
		const model = modelOf("managedRow");
		const things = model.level(RAIL.project)!.things;
		if (things?.kind !== "ready") assert.fail("things not ready");
		const items = menuOf(model, things.here[0]!);
		assert.ok(Array.isArray(items) && !items.includes("p4.coding.move") && items.includes("p4.coding.remove"));
	});

	it("plugin items by order, the kind's own and those that apply, between the base's", () => {
		const fixture = railFixtures.pluginSection();
		const levels = new Map(fixture.inputs.levels);
		const held = level(RAIL.fixDeploy, [RAIL.pi, RAIL.project, RAIL.fixDeploy], { kind: KINDS.session, makes: [] });
		const model = railModelOf({ ...fixture.inputs, levels });
		const row = rowAt(model, RAIL.project, RAIL.fixDeploy);
		const open = railModelOf({ ...fixture.inputs, levels, menuLevels: new Map([[RAIL.fixDeploy, held]]) });
		const items = menuOf(open, row);
		assert.ok(Array.isArray(items));
		assert.deepEqual(items.slice(3, 5), ["p4.coding.copy-link", SEND_TO_BOARD.id]);
		assert.ok(!menuOf(open, rowAt(open, RAIL.pi, RAIL.project)).includes(SEND_TO_BOARD.id));
	});

	it("runs a base item through the rail's calls", async () => {
		const fixture = railFixtures.tree();
		const model = railModelOf(fixture.inputs);
		const menu = model.menu(rowAt(model, RAIL.pi, RAIL.project));
		if (menu.kind !== "ready") assert.fail("menu not ready");
		const archive = menu.items.find((item) => item.id === "p4.coding.archive")!;
		assert.equal(archive.kind, "run");
		if (archive.kind === "run") await archive.run(undefined as never);
		const settings = menu.items.find((item) => item.id === "p4.coding.settings")!;
		if (settings.kind === "run") await settings.run(undefined as never);
		assert.deepEqual(
			fixture.calls.map((call) => call.act),
			["archive", "navigate"],
		);
		assert.equal(fixture.calls[1]!.arg, `/w/${RAIL.pi}/${RAIL.project}/-/~settings?app=p4.coding.app`);
	});
});

describe("the rail model's + New and ⚙", () => {
	it("+ New where makes offers anything; ⚙ on a present place, not on a session or a thing", () => {
		const model = modelOf("tree");
		assert.equal(model.newIn(rowAt(model, RAIL.pi, RAIL.project)), true);
		assert.equal(model.newIn(rowAt(model, RAIL.project, RAIL.fixDeploy)), false);
		assert.equal(
			model.settingsOf(rowAt(model, RAIL.pi, RAIL.project)),
			`/w/${RAIL.pi}/${RAIL.project}/-/~settings?app=p4.coding.app`,
		);
		assert.equal(model.settingsOf(rowAt(model, RAIL.project, RAIL.fixDeploy)), undefined);
	});
});

describe("the rail model's caches", () => {
	it("keeps no held level, child, children list or listed thing alive once the frame lets go of them", async () => {
		const refs = (() => {
			const { inputs } = railFixtures.things();
			const model = railModelOf(inputs);
			for (const workspace of inputs.levels.keys()) model.level(workspace);
			const project = inputs.levels.get(RAIL.project)!;
			// A thing in Rate limit, a session the frame doesn't hold: its link passes it by pi's children's sessions.
			const inSession: RailRow = {
				kind: "thing",
				workspace: RAIL.rateLimit,
				thing: "th-pinned" as ThingId,
				thingKind: KINDS.notes,
				name: "Pinned",
				from: null,
				letIn: true,
				fixed: false,
				hidden: false,
				path: [RAIL.pi, RAIL.project, RAIL.rateLimit],
			};
			assert.equal(inputs.levels.get(RAIL.rateLimit), undefined);
			assert.ok(model.hrefOf(inSession)?.endsWith(`?app=${APPS.coding}`));
			const things = project.things;
			assert.equal(things?.kind, "ready");
			return [
				new WeakRef(project),
				new WeakRef(project.children!),
				new WeakRef(project.children![0]!),
				...(things?.kind === "ready" ? [new WeakRef(things.rows[0]!)] : []),
			];
		})();
		assert.equal(refs.length, 4);
		assert.ok(await collected(refs));
	});
});
