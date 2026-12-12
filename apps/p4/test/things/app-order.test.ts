// Which app draws (`app-order.ts`): for a target each step wins over the ones after it (`?view=` meaning none, `?app=`
// naming a registered app, the path's app, else none); an unregistered `?app=` is passed over. The path's app: the
// deepest row whose Opens with names a registered app, holding below (an inert row counting), an Opens with naming an
// unregistered app passed over and a view Opens with never drawing, rooted at the top of the run naming it (a view or
// an unregistered app passes, another registered app ends it). `?app=`'s root: that run's top where the path picks the
// same app, else none. Where a move or a link from an app goes (`appOfLink`): a workspace's own
// registered Opens with's app, else the drawing app (none of its own, one naming a view or an unregistered app, a
// thing); its address (`linkAddressOf`): a piece keeps the drawing app, no app drawing names none, no link while the
// apps or a workspace's own Opens with aren't in.
// Home: `?app=` where registered, the install's default where registered, the first app, else none;
// loading while the apps, or (with no registered choice) the install's default, are.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/p4/v1/testing";
import "@earendil-works/p4/v1";
import type { KindName, PathRow } from "@earendil-works/p4/v1";
import { appOfLink, type RegisteredApp, type RegisteredApps } from "@earendil-works/p4/v1/web";
import { linkAddressOf, pickApp, pickHomeApp } from "../../src/things/app-order.ts";

/** An app with id `id`. */
function app(id: string): RegisteredApp {
	return {
		app: ids.view(id),
		title: { namespace: "test", key: id, params: [] },
		Icon: () => null,
		View: () => null,
		route: undefined,
		settings: undefined,
		frame: undefined,
		listed: true,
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
	return pick.kind === "app" ? `${pick.app.app}@${pick.root ?? "-"}` : pick.kind;
}

/** `?app=<id>`. */
const asked = (id: string) => ({ kind: "app", app: ids.view(id) }) as const;

const NO_FACE = { kind: "none" } as const;

describe("which app draws a target", () => {
	it("takes each step over the ones after it", () => {
		assert.equal(named(pickApp(asked("test.global"), PATH, APPS)), "test.global@-");
		assert.equal(named(pickApp({ kind: "view", view: ids.view("pi.notes.notes") }, PATH, APPS)), "none");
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
		const view = [row("pi", PI), opening(row("f", TEAM), "pi.notes.notes", "view")];
		assert.equal(named(pickApp(NO_FACE, view, APPS)), "none");
	});

	it("roots an app at the top of the run naming it: a view or an unregistered app passes, another app ends it", () => {
		const run = [
			opening(row("pi", PI), "pi.coding.app"),
			opening(row("f", TEAM), "pi.notes.notes", "view"),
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
	const opened = (app: RegisteredApp) => ({ kind: "app", app: app.app }) as const;
	const lab = { kind: "workspace", workspace: ids.workspace("lab") } as const;
	const robot = { kind: "thing", workspace: ids.workspace("lab"), thing: ids.thing("robot") } as const;
	const opensBoard = { kind: "app", app: BOARD.app } as const;

	// One rule for moves and links (Mario, 2026-12-12): "clicking on a workspace/thing with open in just opens that
	// shit in its app"; only workspaces open with an app.
	it("a workspace whose own Opens with names a registered app opens in that app", () => {
		assert.deepEqual(appOfLink(opened(CODING), lab, opensBoard, APPS), opened(BOARD));
	});

	it("a workspace with none of its own stays in the drawing app, whatever its path inherits", () => {
		assert.deepEqual(appOfLink(opened(BOARD), lab, null, APPS), opened(BOARD));
	});

	it("an own Opens with naming a view or an unregistered app passes: the move stays", () => {
		assert.deepEqual(
			appOfLink(opened(BOARD), lab, { kind: "view", view: ids.view("pi.notes.notes") }, APPS),
			opened(BOARD),
		);
		assert.deepEqual(appOfLink(opened(BOARD), lab, { kind: "app", app: ids.view("gone.app") }, APPS), opened(BOARD));
	});

	it("a thing stays in the drawing app, which shows it as it chooses", () => {
		assert.deepEqual(appOfLink(opened(CODING), robot, opensBoard, APPS), opened(CODING));
	});
});

describe("an app link's address", () => {
	const coding = { kind: "app", app: CODING.app } as const;
	const pi = ids.workspace("pi");
	const lab = ids.workspace("lab");
	const path = [pi, lab];
	const target = { kind: "workspace", workspace: lab } as const;
	const opensBoard = { kind: "app", app: BOARD.app } as const;

	it("names the app the rule picks, the drawing app or the place's own", () => {
		assert.equal(linkAddressOf({ target, path, opensWith: null }, coding, APPS), "/w/pi/lab?app=pi.coding.app");
		assert.equal(
			linkAddressOf({ target, path, opensWith: opensBoard }, coding, APPS),
			"/w/pi/lab?app=acme.board.app",
		);
	});

	it("keeps a link carrying a piece in the drawing app, the piece being its own", () => {
		const to = { target, path, opensWith: opensBoard, piece: ["~settings"] };
		assert.equal(linkAddressOf(to, coding, APPS), "/w/pi/lab/-/~settings?app=pi.coding.app");
	});

	it("names no app where none draws: the page picks the path's app, the place's own first", () => {
		assert.equal(linkAddressOf({ target, path, opensWith: opensBoard }, undefined, undefined), "/w/pi/lab");
	});

	it("gives no link while the apps or the place's own Opens with aren't in", () => {
		assert.equal(linkAddressOf({ target, path, opensWith: null }, coding, undefined), undefined);
		assert.equal(linkAddressOf({ target, path, opensWith: undefined }, coding, APPS), undefined);
	});

	it("names the drawing app for a thing, its Opens with not needed", () => {
		const thing = { kind: "thing", workspace: lab, thing: ids.thing("robot") } as const;
		assert.equal(
			linkAddressOf({ target: thing, path, opensWith: undefined }, coding, APPS),
			"/w/pi/lab/t/robot?app=pi.coding.app",
		);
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
