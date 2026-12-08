// Which app draws (`app-order.ts`): for a target each step wins over the ones after it (`?view=` meaning none, `?app=`
// naming a registered app, the path's app, else none); an unregistered `?app=` is passed over. The path's app: the
// deepest row whose Opens with names a registered app, holding below (an inert row counting), an Opens with naming an
// unregistered app passed over and a view Opens with never drawing, rooted at the top of the run naming it (a view or
// an unregistered app passes, another registered app ends it). `?app=`'s root: that run's top where the path picks the
// same app, else none. Where a move from an app goes (`appOfMove`): the app the target's path picks, else the app it
// leaves; which rows it counts (the whole path) in one block. Home: `?app=` where registered, the install's default
// where registered, the first app, else none; loading while the apps, or (with no registered `?app=`) the install's
// default, are.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/p4/v1/testing";
import "@earendil-works/p4/v1";
import type { KindName, PathRow } from "@earendil-works/p4/v1";
import { appOfMove, pickApp, pickHomeApp } from "../app-order.ts";
import type { RegisteredApp, RegisteredApps } from "../apps.ts";

/** An app with id `id`. */
function app(id: string): RegisteredApp {
	return {
		app: ids.view(id),
		title: { namespace: "test", key: id, params: [] },
		Icon: () => null,
		View: () => null,
		route: undefined,
	};
}

/** The apps as the registry composes them, in plugin order. */
function registered(...apps: readonly RegisteredApp[]): RegisteredApps {
	return { byId: new Map(apps.map((value) => [value.app, { value, plugin: "test" }])), first: apps[0] };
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

const ADMIN = app("p4.admin.app");
const CODING = app("p4.coding.app");
const BOARD = app("acme.board.app");
const LAUNCHER = app("test.launcher");
const APPS = registered(ADMIN, CODING, BOARD, LAUNCHER);
const PI = ids.kind("p4.things.pi");
const PLAIN = ids.kind("p4.things.plain");
const PROJECT = ids.kind("p4.coding.project");
const SESSION = ids.kind("p4.sessions.session");

/** Kim's path: Pi (opening with the coding app) inert, a project, her session. */
const PATH = [opening(row("pi", PI, false), "p4.coding.app"), row("p3", PROJECT), row("s", SESSION)];

/** Pi (the coding app) › blog (Board) › S, the issue's trace. */
const BLOG = [
	opening(row("pi", PI), "p4.coding.app"),
	opening(row("blog", PLAIN), "acme.board.app"),
	row("s", SESSION),
];

/** What a pick names: an app with its root, `none` or `loading`. */
function named(pick: ReturnType<typeof pickApp>): string {
	return pick.kind === "app" ? `${pick.app.app}@${pick.root ?? "-"}` : pick.kind;
}

/** `?app=<id>`. */
const asked = (id: string) => ({ kind: "app", app: ids.view(id) }) as const;

const NO_FACE = { kind: "none" } as const;

describe("which app draws a target", () => {
	it("takes each step over the ones after it", () => {
		assert.equal(named(pickApp(asked("p4.admin.app"), PATH, APPS)), "p4.admin.app@-");
		assert.equal(named(pickApp({ kind: "view", view: ids.view("p4.notes.notes") }, PATH, APPS)), "none");
		assert.equal(named(pickApp(NO_FACE, PATH, APPS)), "p4.coding.app@pi");
		assert.equal(named(pickApp(NO_FACE, [row("pi", PI), row("f", PLAIN)], APPS)), "none");
	});

	it("passes over an unregistered `?app=` as if absent", () => {
		assert.equal(named(pickApp(asked("gone.app"), PATH, APPS)), "p4.coding.app@pi");
	});

	it("an Opens with naming an app on the target, or on an ancestor (holding below), an inert one counting", () => {
		const here = [row("pi", PI), opening(row("f", PLAIN), "acme.board.app")];
		assert.equal(named(pickApp(NO_FACE, here, APPS)), "acme.board.app@f");
		const below = [opening(row("pi", PI, false), "acme.board.app"), row("f", PLAIN, false), row("s", SESSION)];
		assert.equal(named(pickApp(NO_FACE, below, APPS)), "acme.board.app@pi");
	});

	it("the deepest Opens with naming an app wins", () => {
		assert.equal(named(pickApp(NO_FACE, BLOG, APPS)), "acme.board.app@blog");
		assert.equal(named(pickApp(NO_FACE, BLOG.slice(0, 1), APPS)), "p4.coding.app@pi");
	});

	it("passes over an Opens with naming an unregistered app, and never draws by a view Opens with", () => {
		const gone = [opening(row("pi", PI), "acme.board.app"), opening(row("f", PLAIN), "gone.app"), row("s", SESSION)];
		assert.equal(named(pickApp(NO_FACE, gone, APPS)), "acme.board.app@pi");
		const view = [row("pi", PI), opening(row("f", PLAIN), "p4.notes.notes", "view")];
		assert.equal(named(pickApp(NO_FACE, view, APPS)), "none");
	});

	it("roots an app at the top of the run naming it: a view or an unregistered app passes, another app ends it", () => {
		const run = [
			opening(row("pi", PI), "p4.coding.app"),
			opening(row("f", PLAIN), "p4.notes.notes", "view"),
			opening(row("g", PLAIN), "gone.app"),
			opening(row("w", PROJECT), "p4.coding.app"),
			row("s", SESSION),
		];
		assert.equal(named(pickApp(NO_FACE, run, APPS)), "p4.coding.app@pi");
		const ended = [
			opening(row("pi", PI), "p4.coding.app"),
			opening(row("f", PLAIN), "acme.board.app"),
			opening(row("w", PROJECT), "p4.coding.app"),
		];
		assert.equal(named(pickApp(NO_FACE, ended, APPS)), "p4.coding.app@w");
	});

	it("gives `?app=` the run's top where the path picks the same app, else none", () => {
		assert.equal(named(pickApp(asked("p4.coding.app"), PATH, APPS)), "p4.coding.app@pi");
		// The issue's trace: the switcher's Coding at S under blog (Board): no run naming Coding reaches S.
		assert.equal(named(pickApp(asked("p4.coding.app"), BLOG, APPS)), "p4.coding.app@-");
		assert.equal(named(pickApp(asked("acme.board.app"), BLOG, APPS)), "acme.board.app@blog");
		assert.equal(named(pickApp(asked("p4.admin.app"), [row("pi", PI)], APPS)), "p4.admin.app@-");
		// An unregistered app's row between passes: the same root as the pick without `?app=`.
		const gone = [opening(row("pi", PI), "p4.coding.app"), opening(row("f", PLAIN), "gone.app"), row("s", SESSION)];
		assert.equal(named(pickApp(asked("p4.coding.app"), gone, APPS)), named(pickApp(NO_FACE, gone, APPS)));
	});

	it("waits for the apps", () => {
		assert.equal(named(pickApp(NO_FACE, PATH, undefined)), "loading");
	});
});

describe("where a move from an app goes", () => {
	it("stays in the app where no place on the path picks one", () => {
		assert.equal(appOfMove(ADMIN, [row("pi", PI), row("f", PLAIN)], APPS), ADMIN);
		assert.equal(appOfMove(ADMIN, [row("pi", PI), opening(row("f", PLAIN), "p4.notes.notes", "view")], APPS), ADMIN);
		assert.equal(appOfMove(ADMIN, [row("pi", PI), opening(row("f", PLAIN), "gone.app")], APPS), ADMIN);
	});

	it("stays where the path picks the same app", () => {
		assert.equal(appOfMove(CODING, PATH, APPS), CODING);
		assert.equal(appOfMove(BOARD, BLOG, APPS), BOARD);
	});

	it("goes to the app the path picks: blog's Board from the coding app, Pi's coding app from Board", () => {
		assert.equal(appOfMove(CODING, BLOG.slice(0, 2), APPS), BOARD);
		assert.equal(appOfMove(BOARD, BLOG.slice(0, 1), APPS), CODING);
	});

	// Which rows a move counts (Mario's open question, D924: (b), the whole path, decided; (a), only the rows below the
	// root of the app it leaves, recommended). Every case that tells (a) and (b) apart is here.
	describe("which rows it counts: the whole path", () => {
		it("a place above the app's root opening with another app takes the move there", () => {
			// Pi opens with Super Admin; the coding app picked from the switcher at Pi (its root none, its rail at Pi).
			const piAdmin = [opening(row("pi", PI), "p4.admin.app"), row("p3", PROJECT), row("s", SESSION)];
			assert.equal(appOfMove(CODING, piAdmin, APPS), ADMIN);
			assert.equal(appOfMove(CODING, piAdmin.slice(0, 2), APPS), ADMIN);
		});

		it("an inert row's Opens with counts", () => {
			assert.equal(
				appOfMove(CODING, [opening(row("pi", PI, false), "acme.board.app"), row("f", PLAIN)], APPS),
				BOARD,
			);
		});
	});
});

describe("which app draws home", () => {
	it("takes `?app=`, then the install's default, then the first app, each where registered", () => {
		assert.equal(named(pickHomeApp("test.launcher", "p4.coding.app", APPS)), "test.launcher@-");
		assert.equal(named(pickHomeApp(undefined, "test.launcher", APPS)), "test.launcher@-");
		assert.equal(named(pickHomeApp("gone.app", "gone.too", APPS)), "p4.admin.app@-");
		assert.equal(named(pickHomeApp(undefined, null, APPS)), "p4.admin.app@-");
		assert.equal(named(pickHomeApp(undefined, null, registered())), "none");
	});

	it("waits for the install's default only without a registered `?app=`", () => {
		assert.equal(named(pickHomeApp("test.launcher", undefined, APPS)), "test.launcher@-");
		assert.equal(named(pickHomeApp(undefined, undefined, APPS)), "loading");
		assert.equal(named(pickHomeApp(undefined, null, undefined)), "loading");
	});
});
