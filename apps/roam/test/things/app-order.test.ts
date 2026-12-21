// Which app draws (`app-order.ts`): for a target each step wins over the ones after it (`?view=` meaning none, `?app=`
// naming a registered app, the path's app, else none); an unregistered `?app=` is passed over. The path's app: the
// deepest row whose Opens with names a registered app, holding below (an inert row counting), an Opens with naming an
// unregistered app passed over and a view Opens with never drawing, rooted at the top of the run naming it (a view or
// an unregistered app passes, another registered app ends it). `?app=`'s root: that run's top where the path picks the
// same app, else none. Where a move or a link from an app goes (`appOfLink`): a workspace's own
// registered Opens with's app, else the drawing app (none of its own, one naming a view or an unregistered app, a
// thing). Where an arrival address lands (`arrivalOf`): `?from=` by that rule, an unregistered one naming none; with
// the Settings face, `from`'s declared Settings piece, else the generic face; an app outright where registered (else
// none, its piece dropped); a view and nothing named as they are; the path its rows' ids.
// Home: `?app=` where registered, the install's default where registered, the first app, else none;
// loading while the apps, or (with no registered choice) the install's default, are.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import "@earendil-works/pi-roam/v1";
import type { KindName, PathRow } from "@earendil-works/pi-roam/v1";
import type { RegisteredApp, RegisteredApps } from "@earendil-works/pi-roam/v1/web";
import type { RouteOf } from "../../src/api/v1/web/route.ts";
import { appOfLink, arrivalOf, pickApp, pickHomeApp } from "../../src/things/app-order.ts";

/** An app with id `id`. */
function app(id: string): RegisteredApp {
	return {
		id: ids.view(id),
		title: { namespace: "test", key: id, params: [] },
		icon: () => null,
		component: () => null,
		route: undefined,
		settingsPiece: undefined,
		chrome: undefined,
		listed: true,
	};
}

/** The apps as the registry composes them, in plugin order. */
function registered(...apps: readonly RegisteredApp[]): RegisteredApps {
	return { byId: new Map(apps.map((value) => [value.id, { value, plugin: "test" }])), first: apps[0] };
}

/** A path row. */
const row = (id: string, kind: KindName, present = true): PathRow => ({
	workspace: ids.workspace(id),
	kind,
	name: id,
	present,
	opensWith: null,
});

/** `at` with its Opens with naming the app `app` (`view`: naming a view instead). */
const opening = (at: PathRow, app: string, kind: "app" | "view" = "app"): PathRow => ({
	...at,
	opensWith: kind === "app" ? { kind, app: ids.view(app) } : { kind, view: ids.view(app) },
});

const GLOBAL = app("test.global");
const CODING = app("pi.coding.app");
const BOARD = app("acme.board.app");
const LAUNCHER = app("test.launcher");
const APPS = registered(GLOBAL, CODING, BOARD, LAUNCHER);
const PI = ids.kind("pi.things.pi");
const TEAM = ids.kind("acme.team.team");
const PROJECT = ids.kind("pi.coding.project");
const SESSION = ids.kind("pi.sessions.session");

/** Kim's path: Pi (opening with the coding app) inert, a project, her session. */
const PATH = [opening(row("pi", PI, false), "pi.coding.app"), row("p3", PROJECT), row("s", SESSION)];

/** Pi (the coding app) › blog (Board) › S, the issue's trace. */
const BLOG = [opening(row("pi", PI), "pi.coding.app"), opening(row("blog", TEAM), "acme.board.app"), row("s", SESSION)];

/** What a pick names: an app with its root, `none` or `loading`. */
function named(pick: ReturnType<typeof pickApp>): string {
	return pick.kind === "app" ? `${pick.app.id}@${pick.root ?? "-"}` : pick.kind;
}

/** `?app=<id>`. */
const asked = (id: string) => ({ kind: "app", app: ids.view(id) }) as const;

const NO_FACE = { kind: "none" } as const;

describe("which app draws a target", () => {
	it("takes each step over the ones after it", () => {
		assert.equal(named(pickApp(asked("test.global"), PATH, APPS)), "test.global@-");
		assert.equal(
			named(pickApp({ kind: "view", view: ids.view("pi.markdown-documents.document") }, PATH, APPS)),
			"none",
		);
		assert.equal(named(pickApp(NO_FACE, PATH, APPS)), "pi.coding.app@pi");
		assert.equal(named(pickApp(NO_FACE, [row("pi", PI), row("f", TEAM)], APPS)), "none");
	});

	it("passes over an unregistered `?app=` as if absent", () => {
		assert.equal(named(pickApp(asked("gone.app"), PATH, APPS)), "pi.coding.app@pi");
	});

	it("an Opens with naming an app on the target, or on an ancestor (holding below), an inert one counting", () => {
		const here = [row("pi", PI), opening(row("f", TEAM), "acme.board.app")];
		assert.equal(named(pickApp(NO_FACE, here, APPS)), "acme.board.app@f");
		const below = [opening(row("pi", PI, false), "acme.board.app"), row("f", TEAM, false), row("s", SESSION)];
		assert.equal(named(pickApp(NO_FACE, below, APPS)), "acme.board.app@pi");
	});

	it("the deepest Opens with naming an app wins", () => {
		assert.equal(named(pickApp(NO_FACE, BLOG, APPS)), "acme.board.app@blog");
		assert.equal(named(pickApp(NO_FACE, BLOG.slice(0, 1), APPS)), "pi.coding.app@pi");
	});

	it("passes over an Opens with naming an unregistered app, and never draws by a view Opens with", () => {
		const gone = [opening(row("pi", PI), "acme.board.app"), opening(row("f", TEAM), "gone.app"), row("s", SESSION)];
		assert.equal(named(pickApp(NO_FACE, gone, APPS)), "acme.board.app@pi");
		const view = [row("pi", PI), opening(row("f", TEAM), "pi.markdown-documents.document", "view")];
		assert.equal(named(pickApp(NO_FACE, view, APPS)), "none");
	});

	it("roots an app at the top of the run naming it: a view or an unregistered app passes, another app ends it", () => {
		const run = [
			opening(row("pi", PI), "pi.coding.app"),
			opening(row("f", TEAM), "pi.markdown-documents.document", "view"),
			opening(row("g", TEAM), "gone.app"),
			opening(row("w", PROJECT), "pi.coding.app"),
			row("s", SESSION),
		];
		assert.equal(named(pickApp(NO_FACE, run, APPS)), "pi.coding.app@pi");
		const ended = [
			opening(row("pi", PI), "pi.coding.app"),
			opening(row("f", TEAM), "acme.board.app"),
			opening(row("w", PROJECT), "pi.coding.app"),
		];
		assert.equal(named(pickApp(NO_FACE, ended, APPS)), "pi.coding.app@w");
	});

	it("gives `?app=` the run's top where the path picks the same app, else none", () => {
		assert.equal(named(pickApp(asked("pi.coding.app"), PATH, APPS)), "pi.coding.app@pi");
		// The issue's trace: the switcher's Coding at S under blog (Board): no run naming Coding reaches S.
		assert.equal(named(pickApp(asked("pi.coding.app"), BLOG, APPS)), "pi.coding.app@-");
		assert.equal(named(pickApp(asked("acme.board.app"), BLOG, APPS)), "acme.board.app@blog");
		assert.equal(named(pickApp(asked("test.global"), [row("pi", PI)], APPS)), "test.global@-");
		// An unregistered app's row between passes: the same root as the pick without `?app=`.
		const gone = [opening(row("pi", PI), "pi.coding.app"), opening(row("f", TEAM), "gone.app"), row("s", SESSION)];
		assert.equal(named(pickApp(asked("pi.coding.app"), gone, APPS)), named(pickApp(NO_FACE, gone, APPS)));
	});

	it("waits for the apps", () => {
		assert.equal(named(pickApp(NO_FACE, PATH, undefined)), "loading");
	});
});

describe("where a move or a link from an app goes", () => {
	const opened = (app: RegisteredApp) => ({ kind: "app", app: app.id }) as const;
	const lab = { kind: "workspace", workspace: ids.workspace("lab") } as const;
	const robot = { kind: "thing", workspace: ids.workspace("lab"), thing: ids.thing("robot") } as const;
	const opensBoard = { kind: "app", app: BOARD.id } as const;

	// One rule for moves and links; only workspaces open with an app.
	it("a workspace whose own Opens with names a registered app opens in that app", () => {
		assert.deepEqual(appOfLink(opened(CODING), lab, opensBoard, APPS), opened(BOARD));
	});

	it("a workspace with none of its own stays in the drawing app, whatever its path inherits", () => {
		assert.deepEqual(appOfLink(opened(BOARD), lab, null, APPS), opened(BOARD));
	});

	it("an own Opens with naming a view or an unregistered app passes: the move stays", () => {
		assert.deepEqual(
			appOfLink(opened(BOARD), lab, { kind: "view", view: ids.view("pi.markdown-documents.document") }, APPS),
			opened(BOARD),
		);
		assert.deepEqual(appOfLink(opened(BOARD), lab, { kind: "app", app: ids.view("gone.app") }, APPS), opened(BOARD));
	});

	it("a thing stays in the drawing app, which shows it as it chooses", () => {
		assert.deepEqual(appOfLink(opened(CODING), robot, opensBoard, APPS), opened(CODING));
	});
});

describe("where an arrival address lands", () => {
	const pi = row("pi", PI);
	const lab = row("lab", TEAM);
	const labBoard = opening(lab, "acme.board.app");
	const target = { kind: "workspace", workspace: lab.workspace } as const;
	const robot = { kind: "thing", workspace: lab.workspace, thing: ids.thing("robot") } as const;
	const WITH_SETTINGS: RegisteredApp = { ...app("acme.herd.app"), settingsPiece: ["~settings"] };
	const WITH = registered(CODING, BOARD, WITH_SETTINGS);
	/** An arrival address's route. */
	const at = (fields: Partial<RouteOf<"at">> = {}): RouteOf<"at"> => ({
		kind: "at",
		target,
		face: NO_FACE,
		from: undefined,
		piece: [],
		...fields,
	});
	/** The route `at` lands at over `rows`, as its full address's parts. */
	const lands = (arrival: RouteOf<"at">, rows: readonly PathRow[]) => {
		const { path, face, piece, stray } = arrivalOf(arrival, rows, WITH);
		return { path, face, piece, stray };
	};
	const coding = { kind: "app", app: CODING.id } as const;
	const board = { kind: "app", app: BOARD.id } as const;
	const herd = { kind: "app", app: WITH_SETTINGS.id } as const;

	it("from an app: the place's own registered app, else the app it was made in", () => {
		assert.deepEqual(lands(at({ from: CODING.id }), [pi, lab]), {
			path: ["pi", "lab"],
			face: coding,
			piece: [],
			stray: false,
		});
		assert.deepEqual(lands(at({ from: CODING.id }), [pi, labBoard]).face, board);
		assert.deepEqual(lands(at({ target: robot, from: CODING.id }), [pi, labBoard]).face, coding);
	});

	it("from an app no plugin registers: nothing named, the page resolving the target's defaults", () => {
		assert.deepEqual(lands(at({ from: ids.view("gone.app") }), [pi, labBoard]).face, NO_FACE);
	});

	it("a Settings face from an app: its declared Settings piece in it, else the generic face naming the app", () => {
		const settings = { kind: "settings" } as const;
		assert.deepEqual(lands(at({ face: settings, from: WITH_SETTINGS.id }), [pi, labBoard]), {
			path: ["pi", "lab"],
			face: herd,
			piece: ["~settings"],
			stray: false,
		});
		// Its way up goes back to the app (`?from=`).
		assert.deepEqual(lands(at({ face: settings, from: CODING.id }), [pi, lab]).face, {
			kind: "settings",
			from: CODING.id,
		});
		// An app no longer registered names none.
		assert.deepEqual(lands(at({ face: settings, from: ids.view("gone.app") }), [pi, lab]).face, settings);
		assert.deepEqual(lands(at({ face: settings }), [pi, lab]).face, settings);
	});

	it("an app outright with its piece where registered, else nothing named and no piece", () => {
		assert.deepEqual(lands(at({ face: board, piece: ["x"] }), [pi, lab]), {
			path: ["pi", "lab"],
			face: board,
			piece: ["x"],
			stray: false,
		});
		assert.deepEqual(lands(at({ face: { kind: "app", app: ids.view("gone.app") }, piece: ["x"] }), [pi, lab]), {
			path: ["pi", "lab"],
			face: NO_FACE,
			piece: [],
			stray: false,
		});
	});

	it("a view, and nothing named, as they are, with their piece", () => {
		const view = { kind: "view", view: ids.view("pi.markdown-documents.document") } as const;
		assert.deepEqual(lands(at({ face: view, piece: ["n"] }), [pi, lab]).face, view);
		assert.deepEqual(lands(at({ piece: ["n"] }), [pi, labBoard]), {
			path: ["pi", "lab"],
			face: NO_FACE,
			piece: ["n"],
			stray: false,
		});
	});
});

describe("which app draws home", () => {
	it("takes `?app=`, then the install's default, then the first app, each where registered", () => {
		assert.equal(named(pickHomeApp("test.launcher", "pi.coding.app", APPS)), "test.launcher@-");
		assert.equal(named(pickHomeApp(undefined, "test.launcher", APPS)), "test.launcher@-");
		assert.equal(named(pickHomeApp("gone.app", "gone.too", APPS)), "test.global@-");
		assert.equal(named(pickHomeApp(undefined, null, APPS)), "test.global@-");
		assert.equal(named(pickHomeApp(undefined, null, registered())), "none");
	});

	it("waits for the install's default only without a registered `?app=`", () => {
		assert.equal(named(pickHomeApp("test.launcher", undefined, APPS)), "test.launcher@-");
		assert.equal(named(pickHomeApp(undefined, undefined, APPS)), "loading");
		assert.equal(named(pickHomeApp(undefined, null, undefined)), "loading");
	});
});
