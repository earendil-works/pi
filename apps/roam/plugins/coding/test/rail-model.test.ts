// The coding rail's model (`rail-model.ts`) over its fixtures (`fixtures/rail.ts`): levels (sessions newest first, then
// places by name; a fresh Pi's one session; a level answered again keeps its rows), things (here, then from above, each
// in groups by kind as a place's Settings face groups them: override kinds first, the kinds of one interface under its
// heading, a group's rows by name; how many come from above; the hidden ones apart, by name; loading, also while the
// grouping isn't known; kept per listing and grouping), sections (by `order`, ties in plugin order), the things switch,
// the mention a row drags (a place's, a session's, a mentionable kind's thing; none while the types load), folds and
// which rows hold their own place, looks (a row's lead: a present place's fold, a mark or not; none where its kind
// gives a mark; else its icon), links (a row's target by id from the drawing app, a thing the reader only manages its
// Settings face; a place whose own Opens with names another registered app draws that app's mark, everything below it,
// sessions and things, none; a view Opens with and an unregistered app none; the one-shot "Open in Coding" only where
// the tap leaves the coding app), the menu table row by row over the levels an open menu holds (each item offered and
// not by its tick, its call the granted tick's own, Hide on every thing from above, override kinds' too, Show on a
// hidden one, nothing on an inert row, the root's own items, the plugins' items by order and `appliesTo`), pins (Pin
// first on a present session's menu, Unpin where the reader's own mark pins it, setting the mark; none on a place, a
// thing or an inert row, nor while the marks aren't held; a Selection row's parent for Move and next session
// on Archive, pinned or not), `settingsOf`, and its caches letting go of what the holders let go of
// (GC).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type KindName,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { WorkspaceMention } from "@earendil-works/pi-roam/v1/mentions";
import { SessionMention } from "@earendil-works/pi-roam/v1/sessions";
import { collected } from "../../../test/until.ts";
import type { RailRow } from "../contract.web.ts";
import {
	APPS,
	BOARD_ROWS,
	FIXTURE_GROUPING,
	type FixtureLevel,
	fixtureHref,
	KINDS,
	level,
	mayOf,
	PROJECTS,
	PROVIDER_INTERFACE,
	RAIL,
	type RailFixture,
	railFixtures,
	SEND_TO_BOARD,
} from "../fixtures/rail.ts";
import {
	builtInMenu,
	isSelected,
	type LevelAnswer,
	type LevelModel,
	type LevelThings,
	type MenuItem,
	nextOf,
	type PinCall,
	type RailInputs,
	type RailModel,
	type RowMenu,
	railMenusOf,
	railModelOf,
	type ThingGroup,
	type ThingRow,
} from "../rail-model.ts";

/** A fixture's state, its model's inputs changed by `over` (the menus made again over them). */
function stateOf(name: keyof typeof railFixtures, over: Partial<RailInputs> = {}) {
	const fixture = railFixtures[name]();
	return { fixture, model: modelOver(fixture, over) };
}

/** The model of `fixture`'s inputs changed by `over`. */
function modelOver(fixture: RailFixture, over: Partial<RailInputs> = {}): RailModel {
	const inputs = { ...fixture.inputs, ...over };
	return railModelOf({ ...inputs, menus: railMenusOf(inputs) });
}

/** The model of a fixture's inputs, changed by `over`. */
function modelOf(name: keyof typeof railFixtures, over: Partial<RailInputs> = {}): RailModel {
	return stateOf(name, over).model;
}

/** The rows of `groups`, in order. */
function rowsIn(groups: readonly ThingGroup[]): readonly ThingRow[] {
	return groups.flatMap((group) => group.rows);
}

/** A level's rows, in order: its sessions, then its places. */
function rowsOf(level: LevelModel): readonly RailRow[] {
	return [...level.sessions, ...level.places];
}

/** Level `workspace` of `levels` as the model answers it (as a held level's component draws it). */
function levelAt(model: RailModel, levels: ReadonlyMap<WorkspaceId, FixtureLevel>, workspace: WorkspaceId): LevelModel {
	return model.level(levels.get(workspace)!);
}

/** A row's id: its workspace's or its thing's. */
function keyOf(row: RailRow): string {
	return row.kind === "workspace" ? row.workspace : row.thing;
}

/** A state's level `workspace`'s rows' ids, in order. */
function idsOf(name: keyof typeof railFixtures, workspace: WorkspaceId): readonly string[] {
	const { fixture, model } = stateOf(name);
	return rowsOf(levelAt(model, fixture.levels, workspace)).map(keyOf);
}

/** The row of `workspace` at level `at` of `levels`. */
function rowAt(
	model: RailModel,
	levels: ReadonlyMap<WorkspaceId, FixtureLevel>,
	at: WorkspaceId,
	workspace: WorkspaceId,
): RailRow & { readonly kind: "workspace" } {
	const row = rowsOf(levelAt(model, levels, at)).find(
		(each) => each.kind === "workspace" && each.workspace === workspace,
	);
	if (row?.kind !== "workspace") assert.fail(`no row ${workspace} at ${at}`);
	return row;
}

/** Level `workspace`'s things as its component draws them: its listing from the source, the fixtures' grouping. */
function thingsAt(model: RailModel, fixture: RailFixture, workspace: WorkspaceId): LevelThings {
	const path = fixture.levels.get(workspace)?.path ?? [RAIL.pi, RAIL.project, workspace];
	return model.things(workspace, path, model.source.useThings(workspace), FIXTURE_GROUPING);
}

/** Level `workspace`'s things, ready. */
function readyThings(model: RailModel, fixture: RailFixture, workspace: WorkspaceId) {
	const things = thingsAt(model, fixture, workspace);
	if (things.kind !== "ready") assert.fail("things not ready");
	return things;
}

/** `row`'s menu over the levels its open menu would hold, as `levels` has them. */
function menuAt(model: RailModel, levels: ReadonlyMap<WorkspaceId, FixtureLevel>, row: RailRow, pin?: PinCall) {
	const { own, parent, sessions } = model.menus.levelsOf(row);
	const held = {
		own: answerOf(levels.get(own)),
		parent: answerOf(parent && levels.get(parent)),
		sessions: answerOf(sessions && levels.get(sessions.at(-1)!)),
	};
	return pin === undefined ? model.menus.menu(row, held) : builtInMenu(model.menus, row, { ...held, pin });
}

/** A level's facts as the open menu's source answers them: ready, else on its way. */
function answerOf(level: FixtureLevel | undefined): LevelAnswer<FixtureLevel> {
	return level === undefined ? { kind: "loading" } : { kind: "ready", value: level };
}

/** A menu's item ids (ready), its end's last, or "loading". */
function menuOf(
	model: RailModel,
	levels: ReadonlyMap<WorkspaceId, FixtureLevel>,
	row: RailRow,
): readonly string[] | "loading" {
	const menu = menuAt(model, levels, row);
	if (menu.kind !== "ready") return menu.kind === "loading" ? "loading" : assert.fail(`menu ${menu.kind}`);
	return idsIn(menu);
}

/** A ready menu's item ids, its end's last. */
function idsIn(menu: RowMenu & { readonly kind: "ready" }): readonly string[] {
	return [...menu.items, ...menu.end].map((item) => item.id);
}

/** A ready menu's item `id`, in its items or its end. */
function itemIn(menu: RowMenu & { readonly kind: "ready" }, id: string): MenuItem {
	return [...menu.items, ...menu.end].find((item) => item.id === id)!;
}

describe("the rail model's levels", () => {
	it("lists sessions newest first, then places by name; an empty root has none", () => {
		assert.deepEqual(idsOf("tree", RAIL.pi), [RAIL.loose, RAIL.experiments, RAIL.project, RAIL.webshop]);
		assert.deepEqual(idsOf("tree", RAIL.project), [RAIL.fixDeploy, RAIL.rateLimit]);
		assert.deepEqual(idsOf("empty", RAIL.pi), []);
		assert.equal(idsOf("tree", RAIL.webshop).length, 0);
	});

	it("a fresh Pi with one session: that row alone, once", () => {
		assert.deepEqual(idsOf("freshPi", RAIL.pi), [RAIL.loose]);
	});

	it("keeps a level's rows the same objects while its held level is (the views memoize on them)", () => {
		const fixture = railFixtures.tree();
		const first = levelAt(modelOver(fixture), fixture.levels, RAIL.project);
		const second = levelAt(modelOver(fixture, { switches: { things: "all" } }), fixture.levels, RAIL.project);
		assert.equal(first, second);
		const again = { ...fixture.levels.get(RAIL.project)! };
		const third = modelOver(fixture).level(again);
		assert.notEqual(third, first, "another held level: its rows made again");
		assert.equal(third.sessions[0], first.sessions[0], "an unchanged child keeps its row");
	});

	it("many rows and long names stay rows", () => {
		assert.equal(idsOf("manyRows", RAIL.pi).length, 40);
		assert.equal(idsOf("manyRows", RAIL.pi)[0], "ws-s39");
		const { fixture, model } = stateOf("longNames");
		assert.equal(
			rowsOf(levelAt(model, fixture.levels, RAIL.pi)).every((row) => row.name.length > 60),
			true,
		);
	});

	it("an inert way in: its rows named, folding nothing, holding nothing of their own, no menu", () => {
		const { fixture, model } = stateOf("inert");
		const way = rowAt(model, fixture.levels, RAIL.pi, RAIL.project);
		assert.equal(way.presence.kind, "inert");
		assert.equal(model.folds(way), false);
		assert.equal(model.holdsOwn(way), false);
		assert.deepEqual(menuOf(model, fixture.levels, way), []);
		assert.equal(model.settingsOf(way), undefined);
	});
});

describe("the rail model's things", () => {
	it("lists things here, then from above, in groups by kind; the hidden ones apart", () => {
		const { fixture, model } = stateOf("things");
		const things = readyThings(model, fixture, RAIL.project);
		const ids = (rows: readonly ThingRow[]) => rows.map((row) => row.thing);
		const groups = (list: readonly ThingGroup[]) => list.map(({ group, rows }) => [group.key, ids(rows)]);
		// The override kind first (session defaults), then by title.
		assert.deepEqual(groups(things.here), [
			[KINDS.defaults, [RAIL.defaults]],
			[KINDS.document, [RAIL.plan]],
		]);
		// Coding tools (override) first; the two providers one group under their interface, by name.
		assert.deepEqual(groups(things.above), [
			[KINDS.tools, [RAIL.tools]],
			[PROVIDER_INTERFACE, [RAIL.anthropic, RAIL.openai]],
		]);
		assert.equal(things.above[1]!.group.kind, "interface");
		assert.equal(things.aboveCount, 3, "inherited counts rows, not groups");
		assert.deepEqual(ids(things.hidden), [RAIL.hiddenDocument]);
	});

	it("of an override kind from above, lists only the one in effect: a nearer one overrides those above", () => {
		const { fixture, model } = stateOf("overridden");
		const ids = (list: readonly ThingGroup[]) => rowsIn(list).map((row) => row.thing);
		// The project's own session defaults override Pi's: Pi's isn't inherited there; an additive or lone kind still
		// is.
		const project = readyThings(model, fixture, RAIL.project);
		assert.deepEqual(ids(project.here), [RAIL.defaults, RAIL.plan]);
		assert.deepEqual(ids(project.above), [RAIL.tools]);
		assert.equal(project.aboveCount, 1);
		// Its folder inherits both: only the nearest, the project's, applies.
		const folder = readyThings(model, fixture, RAIL.api);
		assert.deepEqual(ids(folder.above), [RAIL.defaults, RAIL.tools]);
		assert.equal(folder.aboveCount, 2);
	});

	it("shows a thing's kind where another of its level's things has the same name", () => {
		const { fixture, model } = stateOf("overridden");
		const kinds = (things: LevelThings & { readonly kind: "ready" }) =>
			[...rowsIn(things.here), ...rowsIn(things.above)].map((row) => [row.thing, row.kindTitle]);
		// The project's document "coding Tools" and Pi's "Coding tools": each says its kind (in any case); the rest
		// nothing.
		assert.deepEqual(kinds(readyThings(model, fixture, RAIL.project)), [
			[RAIL.defaults, undefined],
			[RAIL.plan, KINDS.document],
			[RAIL.tools, KINDS.tools],
		]);
		// The folder lists no two alike.
		assert.deepEqual(
			kinds(readyThings(model, fixture, RAIL.api)).map(([, kind]) => kind),
			[undefined, undefined],
		);
	});

	it("names two alike under one heading each by its own kind; a disabled one's name apart", () => {
		const { fixture, model } = stateOf("sameNames");
		const things = readyThings(model, fixture, RAIL.project);
		// Both providers "Work", under the interface's heading: each says its own kind, never the heading's title.
		assert.deepEqual(
			rowsIn(things.above).map((row) => [row.thing, row.kindTitle]),
			[
				[RAIL.anthropic, KINDS.provider],
				[RAIL.openai, KINDS.openai],
			],
			"each its own kind's title",
		);
		// The note here and the disabled one never show together: the one here says no kind.
		assert.deepEqual(
			rowsIn(things.here).map((row) => [row.thing, row.kindTitle]),
			[[RAIL.plan, undefined]],
			"a disabled one's name is apart",
		);
	});

	it("loading while the listing or the grouping isn't in", () => {
		const loading = stateOf("thingsLoading");
		assert.deepEqual(thingsAt(loading.model, loading.fixture, RAIL.project), { kind: "loading" });
		const { model } = stateOf("things");
		const listed = model.source.useThings(RAIL.project);
		assert.deepEqual(model.things(RAIL.project, [RAIL.pi, RAIL.project], listed, undefined), { kind: "loading" });
	});

	it("keeps a level's things per listing and grouping: the same while they stay, made again for another", () => {
		const { fixture, model } = stateOf("things");
		const path = fixture.levels.get(RAIL.project)!.path;
		const listed = model.source.useThings(RAIL.project);
		const first = model.things(RAIL.project, path, listed, FIXTURE_GROUPING);
		assert.equal(modelOver(fixture).things(RAIL.project, path, listed, FIXTURE_GROUPING), first);
		const regrouped = model.things(RAIL.project, path, listed, { ...FIXTURE_GROUPING });
		assert.notEqual(regrouped, first, "another grouping: the things made again");
	});

	it("a session folds only with things on (over its own things); a place always", () => {
		const off = stateOf("tree");
		assert.equal(
			off.model.folds(rowAt(off.model, off.fixture.levels, RAIL.project, RAIL.fixDeploy)),
			false,
			"a session row has no fold with things off",
		);
		assert.equal(off.model.folds(rowAt(off.model, off.fixture.levels, RAIL.pi, RAIL.project)), true);
		const on = stateOf("things");
		const session = rowAt(on.model, on.fixture.levels, RAIL.project, RAIL.fixDeploy);
		assert.equal(on.model.folds(session), true, "a session row folds with things on");
		assert.equal(on.model.folds(rowAt(on.model, on.fixture.levels, RAIL.pi, RAIL.project)), true);
		assert.equal(on.model.holdsOwn(session), false, "a session row holds nothing of its own");
	});

	it("a session folds only where it holds what the switch shows: a content kind with content, any kind with all", () => {
		const content = stateOf("content");
		const at = (state: ReturnType<typeof stateOf>, workspace: WorkspaceId) =>
			rowAt(state.model, state.fixture.levels, RAIL.project, workspace);
		assert.equal(content.model.folds(at(content, RAIL.fixDeploy)), true, "a document lives there");
		assert.equal(content.model.look(at(content, RAIL.fixDeploy)).lead, "disclosure");
		assert.equal(content.model.folds(at(content, RAIL.rateLimit)), false, "nothing lives there");
		assert.equal(content.model.look(at(content, RAIL.rateLimit)).lead, "none");
		// Configuration alone (session defaults made in the session): no fold with content, one with all.
		const configured = { ...at(content, RAIL.rateLimit), kinds: [KINDS.defaults] };
		assert.equal(content.model.folds(configured), false);
		const all = stateOf("things");
		assert.equal(all.model.folds(configured), true);
		assert.equal(all.model.folds(at(all, RAIL.rateLimit)), false, "nothing lives there");
		// A row that doesn't say what it holds folds with neither: what it holds decides, a Pinned row's as a tree row's.
		const unsaid = { ...at(content, RAIL.fixDeploy), kinds: undefined };
		assert.equal(all.model.folds(unsaid), false);
		assert.equal(content.model.folds(unsaid), false);
	});

	it("a session's things: those living there but its fixed parts, opening in the session's area", () => {
		const { model } = stateOf("things");
		const path = [RAIL.pi, RAIL.project, RAIL.fixDeploy];
		const listed = model.source.useThings(RAIL.fixDeploy);
		const things = model.sessionThings(RAIL.fixDeploy, path, listed, FIXTURE_GROUPING);
		assert.equal(things.kind, "ready");
		if (things.kind !== "ready") return;
		const rows = rowsIn(things.here);
		assert.deepEqual(
			rows.map((row) => row.thing),
			[RAIL.notes],
			"no fixed part, nothing from above",
		);
		assert.equal(things.aboveCount + things.above.length + things.hidden.length, 0);
		const [notes] = rows;
		assert.equal(
			model.linkOf(notes!),
			fixtureHref(
				{ kind: "workspace", workspace: RAIL.fixDeploy },
				{ kind: "piece", piece: ["~thing", RAIL.notes] },
			),
			"opens in the session's area",
		);
		assert.equal(
			model.sessionThings(RAIL.fixDeploy, path, listed, FIXTURE_GROUPING),
			things,
			"the same while its listing stays",
		);
	});
});

describe("the rail model's sections and switch", () => {
	it("keeps the registry's order", () => {
		assert.deepEqual(
			modelOf("pluginSection").sections.map((section) => section.part),
			["pi.coding.pinned-section", PROJECTS.part, "pi.coding.places"],
		);
		assert.deepEqual(modelOf("noSections").sections, []);
	});

	it("turns the things switch through its call", () => {
		const { fixture, model } = stateOf("tree");
		assert.equal(model.thingsShown, "none");
		model.showThings("content");
		assert.deepEqual(fixture.calls, [{ act: "setSwitches", arg: { things: "content" } }]);
	});
});

describe("the rail model's looks", () => {
	it("a kind's CodingRailRows look, else its own icon; a plugin's kind look too", () => {
		const { fixture, model } = stateOf("pluginSection");
		const session = model.look(rowAt(model, fixture.levels, RAIL.project, RAIL.fixDeploy));
		// A session's entry gives its mark and its line; its icon stays the kind's, for its sheet.
		assert.equal(session.icon.kind, "kind");
		assert.notEqual(session.mark, undefined);
		assert.notEqual(session.line, undefined);
		const place = model.look(rowAt(model, fixture.levels, RAIL.pi, RAIL.project));
		assert.equal(place.icon.kind, "kind");
		assert.equal(place.mark, undefined);
		const board: RailRow = { ...rowAt(model, fixture.levels, RAIL.pi, RAIL.webshop), workspaceKind: KINDS.board };
		assert.equal(model.look(board).icon.kind, "row");
		assert.equal(BOARD_ROWS.kind, KINDS.board);
	});

	it("leads with a place's fold, a mark or not; with nothing where the kind gives a mark; else the icon", () => {
		const { fixture, model } = stateOf("things");
		const lead = (row: RailRow, over: RailModel = model) => over.look(row).lead;
		const session = rowAt(model, fixture.levels, RAIL.project, RAIL.fixDeploy);
		assert.equal(lead(session), "disclosure", "a session row leads with its bare fold, things on");
		const off = stateOf("tree");
		assert.equal(
			lead(rowAt(off.model, off.fixture.levels, RAIL.project, RAIL.fixDeploy), off.model),
			"none",
			"a session row has no lead",
		);
		const place = rowAt(model, fixture.levels, RAIL.pi, RAIL.project);
		assert.equal(lead(place), "fold");
		const thing = rowsIn(readyThings(model, fixture, RAIL.project).here)[0]!;
		assert.equal(lead(thing), "icon");
		// A place kind giving a mark: its rows keep their fold (a fold needs a lead), the mark at their end.
		const marked = modelOver(fixture, {
			rows: new Map([[KINDS.project, { kind: KINDS.project, mark: () => null }]]),
		});
		assert.equal(lead(place, marked), "fold", "a place given a mark keeps its fold");
		assert.notEqual(marked.look(place).mark, undefined);
		// An inert way in folds nothing: its icon; an inert session its name alone.
		const inert = stateOf("inert");
		assert.equal(lead(rowAt(inert.model, inert.fixture.levels, RAIL.pi, RAIL.project), inert.model), "icon");
		assert.equal(lead(rowAt(inert.model, inert.fixture.levels, RAIL.project, RAIL.fixDeploy), inert.model), "none");
	});
});

describe("the rail model's links and the apps they open in", () => {
	const { fixture, model } = stateOf("tree");
	const levels = fixture.levels;
	const experiments = rowAt(model, levels, RAIL.pi, RAIL.experiments);
	const thingIn = (path: readonly WorkspaceId[], letIn = true): RailRow => ({
		kind: "thing",
		workspace: path.at(-1)!,
		thing: "th-pinned" as ThingId,
		thingKind: KINDS.document,
		name: "Pinned",
		from: null,
		letIn,
		shares: true,
		places: true,
		fixed: false,
		kept: false,
		hidden: false,
		path,
	});

	it("links each row to its target by id, reading nothing", () => {
		assert.equal(model.linkOf(experiments), fixtureHref({ kind: "workspace", workspace: RAIL.experiments }));
		const thing = thingIn([RAIL.pi, RAIL.experiments]);
		assert.equal(
			model.linkOf(thing),
			fixtureHref({ kind: "thing", workspace: RAIL.experiments, thing: "th-pinned" as ThingId }),
		);
		// No level is needed for a link: a row whose place isn't held links all the same.
		assert.equal(modelOf("loading").linkOf(experiments), model.linkOf(experiments));
	});

	it("a thing the reader only manages links its Settings face; one let in its own", () => {
		const managed = thingIn([RAIL.pi, RAIL.project], false);
		assert.ok(model.linkOf(managed).includes("/settings"));
		assert.ok(!model.linkOf(thingIn([RAIL.pi, RAIL.project])).includes("/settings"));
	});

	it("a place opening with Board draws its mark, from its own facts", () => {
		assert.equal(model.holdsOwn(experiments), true);
		assert.equal(model.opensIn(experiments, levels.get(RAIL.experiments))?.app, APPS.board);
		assert.equal(model.opensIn(experiments, undefined), undefined, "no mark while its own facts aren't in");
	});

	// Mario: "only tapping the lab opens the app, and anything below it stays in coding".
	it("a session or a thing below it stays in the coding app, without the mark", () => {
		const below = levelAt(model, levels, RAIL.experiments).sessions[0]!;
		assert.equal(model.opensIn(below, levels.get(RAIL.experiments)), undefined);
		assert.equal(model.opensIn(thingIn([RAIL.pi, RAIL.experiments]), levels.get(RAIL.experiments)), undefined);
	});

	it("a place opening with a view, or naming an unregistered app, or the coding app, draws no mark", () => {
		for (const opensWith of [
			{ kind: "view", view: "pi.markdown-documents.document" },
			{ kind: "app", app: "gone.app" },
			{ kind: "app", app: APPS.coding },
		] as const) {
			const own = { ...levels.get(RAIL.experiments)!, opensWith: opensWith as never };
			assert.equal(model.opensIn(experiments, own), undefined, JSON.stringify(opensWith));
		}
	});

	// "Open in Coding" only where it does something the tap doesn't. Under the one rule of moves and links a session is
	// reached in its place's app by opening the place, so a row below it offers no "Open in" that app.
	it("Open in Coding on a row whose tap leaves the app; none below it, nor where the tap goes there", () => {
		const openIn = (row: RailRow, held: ReadonlyMap<WorkspaceId, FixtureLevel>) => {
			const menu = menuAt(model, held, row);
			if (menu.kind !== "ready") return "loading";
			return menu.items.find((item) => item.id === "pi.coding.open-in");
		};
		const place = openIn(experiments, levels);
		assert.ok(place !== "loading" && place !== undefined);
		assert.deepEqual(place.title.params, ["app"]);
		assert.equal(openIn(rowAt(model, levels, RAIL.pi, RAIL.project), levels), undefined);
		const session = levelAt(model, levels, RAIL.experiments).sessions[0]!;
		const held = new Map(levels).set(
			"ws-board-work" as WorkspaceId,
			level("ws-board-work" as WorkspaceId, session.path, {
				kind: KINDS.session,
				makes: [],
				opensWith: { kind: "app", app: APPS.board },
			}),
		);
		assert.equal(openIn(session, held), undefined);
	});
});

describe("the rail model's mentions", () => {
	const { fixture, model } = stateOf("tree");
	const levels = fixture.levels;
	const webshop = rowAt(model, levels, RAIL.pi, RAIL.webshop);
	const loose = rowAt(model, levels, RAIL.pi, RAIL.loose);
	const thingOf = (thingKind: KindName): RailRow => ({
		kind: "thing",
		workspace: RAIL.project,
		thing: RAIL.plan,
		thingKind,
		name: "Release plan",
		from: null,
		letIn: true,
		shares: true,
		places: true,
		fixed: false,
		kept: false,
		hidden: false,
		path: [RAIL.pi, RAIL.project],
	});

	it("a place's row drags its workspace mention, a session's its session mention, both labelled by its name", () => {
		assert.deepEqual(model.mentionOf(webshop), {
			kind: "mention",
			type: WorkspaceMention.name,
			subject: { workspace: RAIL.webshop },
			label: "webshop",
		});
		assert.deepEqual(model.mentionOf(loose), {
			kind: "mention",
			type: SessionMention.name,
			subject: { session: RAIL.loose },
			label: "Loose ends",
		});
	});

	it("a thing's row drags its kind's mention where the kind is mentionable on the page, else none", () => {
		assert.deepEqual(model.mentionOf(thingOf(KINDS.document)), {
			kind: "mention",
			type: KINDS.document,
			subject: { workspace: RAIL.project, thing: RAIL.plan },
			label: "Release plan",
		});
		assert.equal(model.mentionOf(thingOf(KINDS.board)), undefined);
	});

	it("none while the mention types load; the same object for the same row", () => {
		assert.equal(modelOver(fixture, { mentionTypes: undefined }).mentionOf(webshop), undefined);
		assert.equal(model.mentionOf(webshop), modelOver(fixture).mentionOf(webshop));
	});
});

describe("the rail model's menus", () => {
	const all = [
		"pi.coding.new",
		"pi.coding.rename",
		"pi.coding.move",
		"pi.coding.share",
		"pi.coding.settings",
		"pi.coding.archive",
		"pi.coding.remove",
	];

	it("a place with every tick: every base item, by order; Archive and Delete last, apart", () => {
		const { fixture, model } = stateOf("tree");
		assert.deepEqual(menuOf(model, fixture.levels, rowAt(model, fixture.levels, RAIL.pi, RAIL.project)), all);
		const menu = menuAt(model, fixture.levels, rowAt(model, fixture.levels, RAIL.pi, RAIL.project));
		assert.deepEqual(menu.kind === "ready" ? menu.end.map((item) => item.id) : menu.kind, [
			"pi.coding.archive",
			"pi.coding.remove",
		]);
	});

	it("each item by its tick: own Rename, Share; the parent's Move for Move, Archive, Remove; New by makes", () => {
		const { fixture, model } = stateOf("tree");
		const levels = new Map(fixture.levels);
		levels.set(RAIL.project, {
			...levels.get(RAIL.project)!,
			makes: [],
			may: mayOf({ rename: false, move: true, hide: true, share: false }),
		});
		levels.set(RAIL.pi, {
			...levels.get(RAIL.pi)!,
			may: mayOf({ rename: true, move: false, hide: true, share: true }),
		});
		assert.deepEqual(menuOf(model, levels, rowAt(model, levels, RAIL.pi, RAIL.project)), ["pi.coding.settings"]);
	});

	// The security review before the release: a move changes who gets a place, so only who may share it moves it.
	it("Move only with the place's own Share too; Archive and Remove by the parent's Move alone", () => {
		const { fixture, model } = stateOf("tree");
		const levels = new Map(fixture.levels);
		levels.set(RAIL.project, {
			...levels.get(RAIL.project)!,
			may: mayOf({ rename: true, move: true, hide: true, share: false }),
		});
		assert.deepEqual(menuOf(model, levels, rowAt(model, levels, RAIL.pi, RAIL.project)), [
			"pi.coding.new",
			"pi.coding.rename",
			"pi.coding.settings",
			"pi.coding.archive",
			"pi.coding.remove",
		]);
	});

	it("waits for the levels its open menu holds: a session's own, its parent's", () => {
		const { fixture, model } = stateOf("tree");
		const row = rowAt(model, fixture.levels, RAIL.project, RAIL.fixDeploy);
		assert.deepEqual(model.menus.levelsOf(row), {
			own: RAIL.fixDeploy,
			parent: RAIL.project,
			sessions: [RAIL.pi, RAIL.project],
		});
		assert.equal(menuOf(model, fixture.levels, row), "loading");
		const held = level(RAIL.fixDeploy, [RAIL.pi, RAIL.project, RAIL.fixDeploy], { kind: KINDS.session, makes: [] });
		const open = new Map(fixture.levels).set(RAIL.fixDeploy, held);
		// A session's own settings are its header's ⚙ once open.
		assert.deepEqual(menuOf(model, open, row), [
			"pi.coding.rename",
			"pi.coding.move",
			"pi.coding.share",
			"pi.coding.settings",
			"pi.coding.archive",
			"pi.coding.remove",
		]);
		const parentless = new Map(open);
		parentless.delete(RAIL.project);
		assert.equal(menuOf(model, parentless, row), "loading", "the parent's Move not in yet");
	});

	// Page audit round 2 (coding D8): a refused or failed level answered nothing, so the menu said Loading for good.
	it("says a refused own level and a failed level, never loading for good; a refused parent gives no Move", () => {
		const { fixture, model } = stateOf("tree");
		const row = rowAt(model, fixture.levels, RAIL.project, RAIL.fixDeploy);
		const held = level(RAIL.fixDeploy, [RAIL.pi, RAIL.project, RAIL.fixDeploy], { kind: KINDS.session, makes: [] });
		const ready = { kind: "ready", value: held } as const;
		const parent = { kind: "ready", value: fixture.levels.get(RAIL.project)! } as const;
		const refused = { kind: "unavailable", why: undefined } as const;
		const failed = { kind: "failed", error: "The server couldn't read it." } as const;
		const sessions = { kind: "loading" } as const;
		assert.deepEqual(model.menus.menu(row, { own: refused, parent, sessions }), { kind: "unavailable" });
		assert.deepEqual(model.menus.menu(row, { own: failed, parent, sessions }), failed);
		assert.deepEqual(model.menus.menu(row, { own: ready, parent: failed, sessions }), failed);
		const noParent = model.menus.menu(row, { own: ready, parent: refused, sessions });
		assert.deepEqual(noParent.kind === "ready" ? idsIn(noParent) : noParent.kind, [
			"pi.coding.rename",
			"pi.coding.share",
			"pi.coding.settings",
		]);
	});

	it("the root: New and Settings only (no Rename: its stored name is no one's to read)", () => {
		const { fixture, model } = stateOf("tree");
		const root: RailRow = {
			kind: "workspace",
			workspace: RAIL.pi,
			workspaceKind: "pi.things.pi" as never,
			name: "Global",
			path: [RAIL.pi],
			presence: { kind: "present", touchedAt: 0 as never, attention: "none", summary: null, marks: {} },
			access: undefined,
			kinds: undefined,
		};
		assert.deepEqual(model.menus.levelsOf(root), { own: RAIL.pi, parent: undefined, sessions: undefined });
		assert.deepEqual(menuOf(model, fixture.levels, root), ["pi.coding.new", "pi.coding.settings"]);
	});

	it("things: Open settings, Rename, Move, Share, Remove living here; Hide from above, an override kind's too; Show on a hidden one", () => {
		const { fixture, model } = stateOf("things");
		const things = readyThings(model, fixture, RAIL.project);
		const [defaults, plan] = rowsIn(things.here);
		const [tools, anthropic] = rowsIn(things.above);
		const [hidden] = things.hidden;
		assert.deepEqual(model.menus.levelsOf(plan!), { own: RAIL.project, parent: undefined, sessions: undefined });
		assert.deepEqual(menuOf(model, fixture.levels, plan!), [
			"pi.coding.rename",
			"pi.coding.move",
			"pi.coding.share",
			"pi.coding.settings",
			"pi.coding.remove",
		]);
		// A fixed one: no Move, no Remove.
		assert.deepEqual(menuOf(model, fixture.levels, defaults!), ["pi.coding.rename", "pi.coding.settings"]);
		assert.deepEqual(menuOf(model, fixture.levels, anthropic!), ["pi.coding.hide", "pi.coding.settings"]);
		// An override kind's (coding tools): Hide too, which hides its kind from above here.
		assert.deepEqual(menuOf(model, fixture.levels, tools!), ["pi.coding.hide", "pi.coding.settings"]);
		const show = menuAt(model, fixture.levels, hidden!);
		assert.equal(show.kind === "ready" && itemIn(show, "pi.coding.hide").title.key, "show");
	});

	it("no Move, Hide or Remove on a thing whose kind asks the reader a higher rung there (`places`)", () => {
		const { fixture, model } = stateOf("unplacedRows");
		const things = readyThings(model, fixture, RAIL.project);
		const [plan] = rowsIn(things.here);
		const [anthropic] = rowsIn(things.above);
		assert.deepEqual(menuOf(model, fixture.levels, plan!), [
			"pi.coding.rename",
			"pi.coding.share",
			"pi.coding.settings",
		]);
		assert.deepEqual(menuOf(model, fixture.levels, anthropic!), ["pi.coding.settings"]);
	});

	it("a thing the reader only manages is never moved, still removed", () => {
		const { fixture, model } = stateOf("managedRow");
		const things = readyThings(model, fixture, RAIL.project);
		const items = menuOf(model, fixture.levels, rowsIn(things.here)[0]!);
		assert.ok(Array.isArray(items) && !items.includes("pi.coding.move") && items.includes("pi.coding.remove"));
	});

	// The security review before the release: a move changes who gets a thing, so only who may share it moves it.
	it("a thing the reader may not share is never moved or shared, still removed", () => {
		const { fixture, model } = stateOf("unsharedRow");
		const things = readyThings(model, fixture, RAIL.project);
		const items = menuOf(model, fixture.levels, rowsIn(things.here)[0]!);
		assert.ok(Array.isArray(items) && !items.includes("pi.coding.move") && items.includes("pi.coding.remove"));
		assert.ok(!items.includes("pi.coding.share"));
	});

	it("a thing's Share opens the share dialog on the thing, at its level", () => {
		const { fixture, model } = stateOf("things");
		const [, plan] = rowsIn(readyThings(model, fixture, RAIL.project).here);
		const menu = menuAt(model, fixture.levels, plan!);
		const share = menu.kind === "ready" ? itemIn(menu, "pi.coding.share") : undefined;
		assert.deepEqual(share?.kind === "dialog" ? share.dialog : share, {
			kind: "share",
			workspace: RAIL.project,
			thing: RAIL.plan,
		});
	});

	it("a thing kept from a config file is never moved or removed, still renamed", () => {
		const { fixture, model } = stateOf("keptRow");
		const things = readyThings(model, fixture, RAIL.project);
		assert.deepEqual(menuOf(model, fixture.levels, rowsIn(things.here)[0]!), [
			"pi.coding.rename",
			"pi.coding.settings",
		]);
	});

	it("a level's content apart: things living there of a content kind", () => {
		const { fixture, model } = stateOf("content");
		const things = readyThings(model, fixture, RAIL.project);
		assert.deepEqual(
			things.content.map((row) => row.thing),
			[RAIL.plan],
			"the document living here",
		);
		assert.ok(!rowsIn(things.here).some((row) => row.thing === RAIL.plan), "not again among the others");
		assert.deepEqual(
			rowsIn(things.here).map((row) => row.thing),
			[RAIL.defaults],
		);
		assert.deepEqual(
			rowsIn(things.above).map((row) => row.thing),
			[RAIL.tools],
			"from above stays apart, its kind's views or not",
		);
	});

	it("plugin items among the base's by order, a tie after the base's, Archive and Delete last; only where they apply", () => {
		const { fixture, model } = stateOf("pluginSection");
		const row = rowAt(model, fixture.levels, RAIL.project, RAIL.fixDeploy);
		const held = level(RAIL.fixDeploy, [RAIL.pi, RAIL.project, RAIL.fixDeploy], { kind: KINDS.session, makes: [] });
		const open = new Map(fixture.levels).set(RAIL.fixDeploy, held);
		const tie = { ...SEND_TO_BOARD, id: "acme.boards.tie", order: 60 };
		const tied = modelOver(fixture, { actions: [SEND_TO_BOARD, tie] });
		// Send to board (55) between Move (40) and Share (60); the tie at 60 after Share.
		assert.deepEqual(menuOf(tied, open, row), [
			"pi.coding.rename",
			"pi.coding.move",
			SEND_TO_BOARD.id,
			"pi.coding.share",
			tie.id,
			"pi.coding.settings",
			"pi.coding.archive",
			"pi.coding.remove",
		]);
		assert.ok(!menuOf(model, open, rowAt(model, open, RAIL.pi, RAIL.project)).includes(SEND_TO_BOARD.id));
	});

	it("runs a base item through the granted tick's call; Settings is a link to the place's Settings face", async () => {
		const { fixture, model } = stateOf("tree");
		const menu = menuAt(model, fixture.levels, rowAt(model, fixture.levels, RAIL.pi, RAIL.project));
		if (menu.kind !== "ready") assert.fail("menu not ready");
		const archive = itemIn(menu, "pi.coding.archive");
		assert.equal(archive.kind, "run");
		if (archive.kind === "run") await archive.run(context);
		const settings = itemIn(menu, "pi.coding.settings");
		assert.deepEqual(
			settings.kind === "link" ? settings.href : settings.kind,
			fixtureHref({ kind: "workspace", workspace: RAIL.project }, { kind: "settings" }),
		);
		assert.deepEqual(fixture.calls, [{ act: "archive", arg: { workspace: RAIL.project, archived: true } }]);
	});
});

describe("the rail model's pins", () => {
	/** `workspace`'s session row at level `at` of the pinned fixture and its menu, its own level held. */
	function sessionMenu(at: WorkspaceId, workspace: WorkspaceId) {
		const { fixture, model } = stateOf("pinned");
		const held = level(workspace, [at, workspace], { kind: KINDS.session, makes: [] });
		const levels = new Map(fixture.levels).set(workspace, held);
		const row = rowAt(model, fixture.levels, at, workspace);
		const calls: { session: WorkspaceId; pinned: boolean }[] = [];
		const menu = menuAt(model, levels, row, async (session, pinned) => {
			calls.push({ session, pinned });
		});
		if (menu.kind !== "ready") assert.fail("menu not ready");
		return { calls, menu };
	}

	it("Pin first on a present session, Unpin on one the reader's mark pins; each sets the reader's mark", async () => {
		const pin = sessionMenu(RAIL.project, RAIL.rateLimit);
		assert.equal(idsIn(pin.menu)[0], "pi.coding.pin", "Pin before Open in, first");
		const unpin = sessionMenu(RAIL.pi, RAIL.loose);
		assert.equal(idsIn(unpin.menu)[0], "pi.coding.unpin", "Unpin only on a pinned row");
		assert.ok(!idsIn(unpin.menu).includes("pi.coding.pin"), "no Pin on a pinned row");
		for (const { calls, menu } of [pin, unpin]) {
			const [item] = menu.items;
			if (item?.kind !== "run") assert.fail("Pin runs");
			await item.run(context);
			assert.equal(item.title.key, item.id === "pi.coding.pin" ? "pin" : "unpin");
			assert.deepEqual(calls, [
				item.id === "pi.coding.pin"
					? { session: RAIL.rateLimit, pinned: true }
					: { session: RAIL.loose, pinned: false },
			]);
		}
	});

	it("no Pin on a place, a thing, an inert row, nor while the reader's marks aren't held", () => {
		const { fixture, model } = stateOf("pinned");
		const pin = async () => {};
		const pins = (menu: RowMenu) => {
			if (menu.kind !== "ready") assert.fail("menu not ready");
			return idsIn(menu).some((id) => id === "pi.coding.pin" || id === "pi.coding.unpin");
		};
		const place = rowAt(model, fixture.levels, RAIL.pi, RAIL.project);
		assert.equal(pins(menuAt(model, fixture.levels, place, pin)), false, "a place's menu offers no Pin");
		const things = stateOf("things");
		const [, plan] = rowsIn(readyThings(things.model, things.fixture, RAIL.project).here);
		assert.equal(pins(menuAt(things.model, things.fixture.levels, plan!, pin)), false, "no Pin on a thing");
		const inert = stateOf("inert");
		const way = rowAt(inert.model, inert.fixture.levels, RAIL.pi, RAIL.project);
		assert.equal(pins(menuAt(inert.model, inert.fixture.levels, way, pin)), false, "nothing on an inert row");
		const row = rowAt(model, fixture.levels, RAIL.pi, RAIL.loose);
		assert.equal(pins(menuAt(model, fixture.levels, row)), false, "no pin action in a replacement's menu");
	});
});

describe("a row in Pinned", () => {
	it("reads its parent for Move and opens its parent on Archive", async () => {
		const { fixture, model } = stateOf("pinned");
		const row = {
			...rowAt(model, fixture.levels, RAIL.project, RAIL.fixDeploy),
			path: [RAIL.project, RAIL.fixDeploy],
		};
		assert.deepEqual(
			model.menus.levelsOf(row),
			{
				own: RAIL.fixDeploy,
				parent: RAIL.project,
				sessions: [RAIL.project],
			},
			"the two-id path names the session and its level",
		);
		const held = level(row.workspace, row.path, { kind: KINDS.session, makes: [] });
		const open = new Map(fixture.levels).set(row.workspace, held);
		const menu = menuAt(model, open, row);
		if (menu.kind !== "ready") assert.fail("menu not ready");
		const move = itemIn(menu, "pi.coding.move");
		if (move.kind !== "dialog" || move.dialog.kind !== "move-workspace") assert.fail("Move dialog missing");
		assert.equal(move.dialog.parent, RAIL.project, "Move starts at the pinned session's parent");
		const archive = itemIn(menu, "pi.coding.archive");
		if (archive.kind !== "run") assert.fail("Archive missing");
		await archive.run(context);
		assert.deepEqual(
			fixture.calls[0],
			{ act: "leave", arg: { session: row.workspace, place: RAIL.project } },
			"Archive opens the pinned row's own parent",
		);
	});
});

describe("the rail model's leaving session", () => {
	/** `workspace`'s session row at level `at`, its menu's `id` item's call run as its dialog or the menu runs it. */
	async function runOn(fixture: RailFixture, model: RailModel, at: WorkspaceId, workspace: WorkspaceId, id: string) {
		const held = level(workspace, [...fixture.levels.get(at)!.path, workspace], { kind: KINDS.session, makes: [] });
		const menu = menuAt(
			model,
			new Map(fixture.levels).set(workspace, held),
			rowAt(model, fixture.levels, at, workspace),
		);
		if (menu.kind !== "ready") assert.fail("menu not ready");
		const item = itemIn(menu, id);
		if (item.kind === "run") await item.run(context);
		else if (item.kind === "dialog" && item.dialog.kind === "remove") await item.dialog.remove(context);
		else assert.fail(`${id} runs nothing`);
	}

	it("Archive and Delete leave for the session's parent (its start composer), before the call", async () => {
		const { fixture, model } = stateOf("tree");
		await runOn(fixture, model, RAIL.project, RAIL.fixDeploy, "pi.coding.archive");
		await runOn(fixture, model, RAIL.project, RAIL.rateLimit, "pi.coding.remove");
		await runOn(fixture, model, RAIL.experiments, "ws-board-work" as WorkspaceId, "pi.coding.archive");
		assert.deepEqual(fixture.calls, [
			{ act: "leave", arg: { session: RAIL.fixDeploy, place: RAIL.project } },
			{ act: "archive", arg: { workspace: RAIL.fixDeploy, archived: true } },
			{ act: "leave", arg: { session: RAIL.rateLimit, place: RAIL.project } },
			{ act: "remove", arg: { workspace: RAIL.rateLimit } },
			{ act: "leave", arg: { session: "ws-board-work", place: RAIL.experiments } },
			{ act: "archive", arg: { workspace: "ws-board-work", archived: true } },
		]);
	});

	it("hands the rail's focus to the session below, the last one's to the one above, none while its level loads", () => {
		const { fixture, model } = stateOf("tree");
		const sessions = { kind: "ready", value: fixture.levels.get(RAIL.project)! } as const;
		const fix = rowAt(model, fixture.levels, RAIL.project, RAIL.fixDeploy);
		const rate = rowAt(model, fixture.levels, RAIL.project, RAIL.rateLimit);
		assert.equal(nextOf(fix, sessions), RAIL.rateLimit);
		assert.equal(nextOf(rate, sessions), RAIL.fixDeploy);
		assert.equal(nextOf(fix, { kind: "loading" }), undefined);
	});

	it("leaves for the parent also with the session's level not in", async () => {
		const { fixture, model } = stateOf("tree");
		const row = rowAt(model, fixture.levels, RAIL.project, RAIL.fixDeploy);
		const own = level(RAIL.fixDeploy, row.path, { kind: KINDS.session, makes: [] });
		const menu = model.menus.menu(row, {
			own: { kind: "ready", value: own },
			parent: { kind: "ready", value: fixture.levels.get(RAIL.project)! },
			sessions: { kind: "loading" },
		});
		if (menu.kind !== "ready") assert.fail("menu not ready");
		const archive = itemIn(menu, "pi.coding.archive");
		if (archive.kind === "run") await archive.run(context);
		assert.deepEqual(fixture.calls, [
			{ act: "leave", arg: { session: RAIL.fixDeploy, place: RAIL.project } },
			{ act: "archive", arg: { workspace: RAIL.fixDeploy, archived: true } },
		]);
	});
});

describe("the rail model's + New and ⚙", () => {
	it("+ New where the root's makes offers anything; ⚙ on a present place, not on a session or a thing", () => {
		const { fixture, model } = stateOf("tree");
		const project = rowAt(model, fixture.levels, RAIL.pi, RAIL.project);
		const session = rowAt(model, fixture.levels, RAIL.project, RAIL.fixDeploy);
		assert.equal(model.offersAny(fixture.levels.get(RAIL.pi)), true);
		assert.equal(
			model.settingsOf(project),
			fixtureHref({ kind: "workspace", workspace: RAIL.project }, { kind: "settings" }),
		);
		assert.equal(model.settingsOf(session), undefined);
	});
});

describe("the rail model's caches", () => {
	it("keeps no held level, child, its row and mention, children list or listed thing alive once its holders let go of them", async () => {
		const refs = (() => {
			const { fixture, model } = stateOf("things");
			for (const held of fixture.levels.values()) model.level(held);
			const project = fixture.levels.get(RAIL.project)!;
			const row = rowAt(model, fixture.levels, RAIL.project, RAIL.fixDeploy);
			nextOf(row, { kind: "ready", value: project });
			const mention = model.mentionOf(row);
			assert.ok(mention !== undefined);
			const listed = model.source.useThings(RAIL.project);
			readyThings(model, fixture, RAIL.project);
			assert.equal(listed.kind, "ready");
			return [
				new WeakRef(project),
				new WeakRef(project.children!),
				new WeakRef(project.children![0]!),
				new WeakRef(row),
				new WeakRef(mention),
				new WeakRef(listed),
				...(listed.kind === "ready" ? [new WeakRef(listed.rows[0]!)] : []),
			];
		})();
		assert.equal(refs.length, 7);
		assert.ok(await collected(refs));
	});
});

// Page audit round 2 (coding D9): a thing shown at one place lit its row at every level listing it (inherited there).
describe("the rail's selection", () => {
	it("matches a workspace row by its workspace, a thing's row by the thing at its own level", () => {
		const at = (workspace: WorkspaceId): RailRow => ({
			kind: "thing",
			workspace,
			thing: RAIL.tools,
			thingKind: KINDS.tools,
			name: "Coding tools",
			from: workspace === RAIL.pi ? null : RAIL.pi,
			letIn: true,
			shares: true,
			places: true,
			fixed: false,
			kept: false,
			hidden: false,
			path: [RAIL.pi],
		});
		const shown = { kind: "thing", workspace: RAIL.project, thing: RAIL.tools } as const;
		assert.equal(isSelected(at(RAIL.project), shown), true);
		assert.equal(isSelected(at(RAIL.pi), shown), false, "the same thing where it lives is another row");
		const session = rowAt(modelOf("tree"), railFixtures.tree().levels, RAIL.project, RAIL.fixDeploy);
		assert.equal(isSelected(session, { kind: "workspace", workspace: RAIL.fixDeploy }), true);
		assert.equal(isSelected(session, { kind: "workspace", workspace: RAIL.rateLimit }), false);
		assert.equal(isSelected(session, undefined), false);
	});
});
