// Which app draws (`app-order.ts`): for a target each step wins over the ones after it (`?app=` naming a registered
// app, `?view=` meaning none, the path's nearest anchored app, else none); an unregistered `?app=` is passed over; an
// anchored `?app=` takes the nearest row of its root kind as its root, none when its kind isn't on the path; the
// nearest anchored app is the deepest row, an inert one counting, its first app by plugin name; a global `?app=` has no
// root. Home: `?app=` where registered, the install's default where registered, the first global app, else none;
// loading while the apps, or (with no registered `?app=`) the install's default, are.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/p4/v1/testing";
import "@earendil-works/p4/v1";
import type { KindName, PathRow } from "@earendil-works/p4/v1";
import { pickApp, pickHomeApp } from "../app-order.ts";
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
});

const CODING = app("@earendil-works/p4-coding.app", ids.kind("@earendil-works/p4-coding.coding"));
const SECOND = app("other.coding", ids.kind("@earendil-works/p4-coding.coding"));
const NESTED = app("nested.app", ids.kind("nested.kind"));
const ADMIN = app("@earendil-works/p4-admin.app");
const LAUNCHER = app("test.launcher");
const APPS = registered(ADMIN, CODING, SECOND, NESTED, LAUNCHER);

/** Kim's path: Pi and Coding inert, a project, her session. */
const PATH = [
	row("pi", ids.kind("@earendil-works/p4-things.pi"), false),
	row("coding", ids.kind("@earendil-works/p4-coding.coding"), false),
	row("p3", ids.kind("@earendil-works/p4-coding.project")),
	row("s", ids.kind("@earendil-works/p4-sessions.session")),
];

/** What a pick names: an app with its root, `none` or `loading`. */
function named(pick: ReturnType<typeof pickApp>): string {
	return pick.kind === "app" ? `${pick.app.app}@${pick.root ?? "-"}` : pick.kind;
}

describe("which app draws a target", () => {
	it("takes each step over the ones after it", () => {
		assert.equal(
			named(pickApp({ kind: "app", app: ids.view("@earendil-works/p4-admin.app") }, PATH, APPS)),
			"@earendil-works/p4-admin.app@-",
		);
		assert.equal(
			named(pickApp({ kind: "view", view: ids.view("@earendil-works/p4-notes.notes") }, PATH, APPS)),
			"none",
		);
		assert.equal(named(pickApp({ kind: "none" }, PATH, APPS)), "@earendil-works/p4-coding.app@coding");
		assert.equal(
			named(
				pickApp(
					{ kind: "none" },
					[
						row("pi", ids.kind("@earendil-works/p4-things.pi")),
						row("f", ids.kind("@earendil-works/p4-things.plain")),
					],
					APPS,
				),
			),
			"none",
		);
	});

	it("passes over an unregistered `?app=` as if absent", () => {
		assert.equal(
			named(pickApp({ kind: "app", app: ids.view("gone.app") }, PATH, APPS)),
			"@earendil-works/p4-coding.app@coding",
		);
	});

	it("gives an anchored `?app=` the nearest row of its root kind, none when its kind isn't on the path", () => {
		assert.equal(named(pickApp({ kind: "app", app: ids.view("other.coding") }, PATH, APPS)), "other.coding@coding");
		assert.equal(named(pickApp({ kind: "app", app: ids.view("nested.app") }, PATH, APPS)), "nested.app@-");
	});

	it("takes the deepest anchored row, an inert one counting, and its kind's first app by plugin name", () => {
		const nested = [
			...PATH.slice(0, 3),
			row("n", ids.kind("nested.kind"), false),
			row("s", ids.kind("@earendil-works/p4-sessions.session")),
		];
		assert.equal(named(pickApp({ kind: "none" }, nested, APPS)), "nested.app@n");
		assert.equal(named(pickApp({ kind: "none" }, PATH.slice(0, 2), APPS)), "@earendil-works/p4-coding.app@coding");
	});

	it("waits for the apps", () => {
		assert.equal(named(pickApp({ kind: "none" }, PATH, undefined)), "loading");
	});
});

describe("which app draws home", () => {
	it("takes `?app=`, then the install's default, then the first global app, each where registered", () => {
		assert.equal(named(pickHomeApp("test.launcher", "@earendil-works/p4-coding.app", APPS)), "test.launcher@-");
		assert.equal(named(pickHomeApp(undefined, "test.launcher", APPS)), "test.launcher@-");
		assert.equal(named(pickHomeApp("gone.app", "gone.too", APPS)), "@earendil-works/p4-admin.app@-");
		assert.equal(named(pickHomeApp(undefined, null, APPS)), "@earendil-works/p4-admin.app@-");
		assert.equal(named(pickHomeApp(undefined, null, registered(CODING))), "none");
	});

	it("waits for the install's default only without a registered `?app=`", () => {
		assert.equal(named(pickHomeApp("test.launcher", undefined, APPS)), "test.launcher@-");
		assert.equal(named(pickHomeApp(undefined, undefined, APPS)), "loading");
		assert.equal(named(pickHomeApp(undefined, null, undefined)), "loading");
	});
});
