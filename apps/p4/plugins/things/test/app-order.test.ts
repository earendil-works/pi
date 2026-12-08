// Which app draws (`app-order.ts`): for a target each step wins over the ones after it (`?app=` naming a registered
// app, `?view=` meaning none, the path's nearest anchored app, else none); an unregistered `?app=` is passed over; an
// anchored `?app=` takes the nearest row of its root kind as its root, none when its kind isn't on the path; the
// nearest anchored app is the deepest row, an inert one counting, its first app by plugin name; a global `?app=` has no
// root. Opens with an app: the deepest row naming a registered app or rooting one wins, holding below (an inert row
// counting), the Opens with over its kind's anchoring on one row, an unregistered one passed over, rooted at the top of
// the run naming it (a view Opens with passes, another app ends it); `?app=`'s root by Opens with; `keepsApp` by root
// kind or Opens with. Home: `?app=` where registered, the install's default where registered, the first global app,
// else none; loading while the apps, or (with no registered `?app=`) the install's default, are.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/p4/v1/testing";
import "@earendil-works/p4/v1";
import type { KindName, PathRow } from "@earendil-works/p4/v1";
import { keepsApp, pickApp, pickHomeApp } from "../app-order.ts";
import type { RegisteredApp, RegisteredApps } from "../apps.ts";

/** An app with id `app`, anchored to `root` (none: global). */
function app(id: string, root?: KindName): RegisteredApp {
	return {
		app: ids.view(id),
		title: { namespace: "test", key: id, params: [] },
		Icon: () => null,
		View: () => null,
		root,
		route: undefined,
		phoneBar: undefined,
	};
}

/** The apps as the registry composes them, in plugin order. */
function registered(...apps: readonly RegisteredApp[]): RegisteredApps {
	const byRoot = new Map<KindName, RegisteredApp>();
	for (const each of apps) if (each.root !== undefined && !byRoot.has(each.root)) byRoot.set(each.root, each);
	return {
		byId: new Map(apps.map((value) => [value.app, { value, plugin: "test" }])),
		byRoot,
		firstGlobal: apps.find(({ root }) => root === undefined),
	};
}

/** A path row. */
const row = (id: string, kind: KindName, present = true): PathRow => ({
	workspace: ids.workspace(id),
	kind,
	name: id,
	present,
	opensWith: null,
});

const CODING = app("p4.coding.app", ids.kind("p4.coding.coding"));
const SECOND = app("other.coding", ids.kind("p4.coding.coding"));
const NESTED = app("nested.app", ids.kind("nested.kind"));
const ADMIN = app("p4.admin.app");
const LAUNCHER = app("test.launcher");
const APPS = registered(ADMIN, CODING, SECOND, NESTED, LAUNCHER);

/** Kim's path: Pi and Coding inert, a project, her session. */
const PATH = [
	row("pi", ids.kind("p4.things.pi"), false),
	row("coding", ids.kind("p4.coding.coding"), false),
	row("p3", ids.kind("p4.coding.project")),
	row("s", ids.kind("p4.sessions.session")),
];

/** `at` with its Opens with naming the app `app` (`view`: naming a view instead). */
const opening = (at: PathRow, app: string, kind: "app" | "view" = "app"): PathRow => ({
	...at,
	opensWith: kind === "app" ? { kind, app: ids.view(app) } : { kind, view: ids.view(app) },
});

const GLOBAL = app("global.app");
const WITH_GLOBAL = registered(ADMIN, CODING, SECOND, NESTED, LAUNCHER, GLOBAL);
const PI = ids.kind("p4.things.pi");
const PLAIN = ids.kind("p4.things.plain");
const PROJECT = ids.kind("p4.coding.project");
const SESSION = ids.kind("p4.sessions.session");

/** What a pick names: an app with its root, `none` or `loading`. */
function named(pick: ReturnType<typeof pickApp>): string {
	return pick.kind === "app" ? `${pick.app.app}@${pick.root ?? "-"}` : pick.kind;
}

describe("which app draws a target", () => {
	it("takes each step over the ones after it", () => {
		assert.equal(named(pickApp({ kind: "app", app: ids.view("p4.admin.app") }, PATH, APPS)), "p4.admin.app@-");
		assert.equal(named(pickApp({ kind: "view", view: ids.view("p4.notes.notes") }, PATH, APPS)), "none");
		assert.equal(named(pickApp({ kind: "none" }, PATH, APPS)), "p4.coding.app@coding");
		assert.equal(
			named(
				pickApp(
					{ kind: "none" },
					[row("pi", ids.kind("p4.things.pi")), row("f", ids.kind("p4.things.plain"))],
					APPS,
				),
			),
			"none",
		);
	});

	it("passes over an unregistered `?app=` as if absent", () => {
		assert.equal(named(pickApp({ kind: "app", app: ids.view("gone.app") }, PATH, APPS)), "p4.coding.app@coding");
	});

	it("gives an anchored `?app=` the nearest row of its root kind, none when its kind isn't on the path", () => {
		assert.equal(named(pickApp({ kind: "app", app: ids.view("other.coding") }, PATH, APPS)), "other.coding@coding");
		assert.equal(named(pickApp({ kind: "app", app: ids.view("nested.app") }, PATH, APPS)), "nested.app@-");
	});

	it("takes the deepest anchored row, an inert one counting, and its kind's first app by plugin name", () => {
		const nested = [
			...PATH.slice(0, 3),
			row("n", ids.kind("nested.kind"), false),
			row("s", ids.kind("p4.sessions.session")),
		];
		assert.equal(named(pickApp({ kind: "none" }, nested, APPS)), "nested.app@n");
		assert.equal(named(pickApp({ kind: "none" }, PATH.slice(0, 2), APPS)), "p4.coding.app@coding");
	});

	it("an Opens with naming an app on the target, or on an ancestor (holding below), an inert one counting", () => {
		const here = [row("pi", PI), opening(row("f", PLAIN), "global.app")];
		assert.equal(named(pickApp({ kind: "none" }, here, WITH_GLOBAL)), "global.app@f");
		const below = [opening(row("pi", PI, false), "global.app"), row("f", PLAIN, false), row("s", SESSION)];
		assert.equal(named(pickApp({ kind: "none" }, below, WITH_GLOBAL)), "global.app@pi");
	});

	it("on one row an Opens with naming an app wins over its kind's anchoring", () => {
		const both = [row("pi", PI), opening(row("coding", ids.kind("p4.coding.coding")), "global.app")];
		assert.equal(named(pickApp({ kind: "none" }, both, WITH_GLOBAL)), "global.app@coding");
	});

	it("the deepest wins: a root kind below an Opens with, or an Opens with below a root kind", () => {
		const kindBelow = [opening(row("pi", PI), "global.app"), row("n", ids.kind("nested.kind")), row("s", SESSION)];
		assert.equal(named(pickApp({ kind: "none" }, kindBelow, WITH_GLOBAL)), "nested.app@n");
		const appBelow = [row("pi", PI), row("n", ids.kind("nested.kind")), opening(row("f", PLAIN), "global.app")];
		assert.equal(named(pickApp({ kind: "none" }, appBelow, WITH_GLOBAL)), "global.app@f");
	});

	it("passes over an Opens with naming an unregistered app, and never draws by a view Opens with", () => {
		const gone = [opening(row("pi", PI), "global.app"), opening(row("f", PLAIN), "gone.app"), row("s", SESSION)];
		assert.equal(named(pickApp({ kind: "none" }, gone, WITH_GLOBAL)), "global.app@pi");
		const view = [row("pi", PI), opening(row("f", PLAIN), "p4.notes.notes", "view")];
		assert.equal(named(pickApp({ kind: "none" }, view, WITH_GLOBAL)), "none");
	});

	it("roots an app picked by Opens with at the top of the run naming it: a view passes, another app ends it", () => {
		const run = [
			opening(row("pi", PI), "global.app"),
			opening(row("f", PLAIN), "p4.notes.notes", "view"),
			opening(row("w", PROJECT), "global.app"),
			row("s", SESSION),
		];
		assert.equal(named(pickApp({ kind: "none" }, run, WITH_GLOBAL)), "global.app@pi");
		const ended = [
			opening(row("pi", PI), "global.app"),
			opening(row("f", PLAIN), "test.launcher"),
			opening(row("w", PROJECT), "global.app"),
		];
		assert.equal(named(pickApp({ kind: "none" }, ended, WITH_GLOBAL)), "global.app@w");
	});

	it("gives `?app=` the root an Opens with names, the deeper of that and its root kind; a global app none else", () => {
		const underPi = [opening(row("pi", PI), "global.app"), row("f", PLAIN), row("s", SESSION)];
		assert.equal(named(pickApp({ kind: "app", app: ids.view("global.app") }, underPi, WITH_GLOBAL)), "global.app@pi");
		assert.equal(
			named(pickApp({ kind: "app", app: ids.view("global.app") }, [row("pi", PI)], WITH_GLOBAL)),
			"global.app@-",
		);
		const opened = [
			row("pi", PI),
			opening(row("coding", PLAIN), "p4.coding.app"),
			row("n", ids.kind("p4.coding.coding")),
		];
		assert.equal(
			named(pickApp({ kind: "app", app: ids.view("p4.coding.app") }, opened, WITH_GLOBAL)),
			"p4.coding.app@n",
		);
	});

	it("keeps an anchored app where the path has its root kind or a row naming it in Opens with; a global one anywhere", () => {
		assert.equal(keepsApp(NESTED, [row("pi", PI), row("f", PLAIN)]), false);
		assert.equal(keepsApp(NESTED, [opening(row("pi", PI), "nested.app"), row("f", PLAIN)]), true);
		assert.equal(keepsApp(NESTED, [opening(row("pi", PI), "global.app"), row("n", ids.kind("nested.kind"))]), true);
		assert.equal(keepsApp(GLOBAL, [row("pi", PI)]), true);
	});

	it("waits for the apps", () => {
		assert.equal(named(pickApp({ kind: "none" }, PATH, undefined)), "loading");
	});
});

describe("which app draws home", () => {
	it("takes `?app=`, then the install's default, then the first global app, each where registered", () => {
		assert.equal(named(pickHomeApp("test.launcher", "p4.coding.app", APPS)), "test.launcher@-");
		assert.equal(named(pickHomeApp(undefined, "test.launcher", APPS)), "test.launcher@-");
		assert.equal(named(pickHomeApp("gone.app", "gone.too", APPS)), "p4.admin.app@-");
		assert.equal(named(pickHomeApp(undefined, null, APPS)), "p4.admin.app@-");
		assert.equal(named(pickHomeApp(undefined, null, registered(CODING))), "none");
	});

	it("waits for the install's default only without a registered `?app=`", () => {
		assert.equal(named(pickHomeApp("test.launcher", undefined, APPS)), "test.launcher@-");
		assert.equal(named(pickHomeApp(undefined, undefined, APPS)), "loading");
		assert.equal(named(pickHomeApp(undefined, null, undefined)), "loading");
	});
});
