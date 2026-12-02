// The view order (`view-order.ts`): at the page level each step wins over the ones after it (the address's view,
// Opens with, the inherited app only where its app shows the workspace, its own view, Settings); an asked id counts
// only where it is offered; inside a host the inherited app isn't picked (but stays offered) and a view that never
// nests is skipped at every step; loading while the inherited app is. A thing: asked, Opens with, its kind's first,
// its interface's first, Settings. A person or group: asked, the first, else none. Home: asked, the install's default,
// the first home view by plugin name, else none; a valid asked one decides while the default loads, nothing else does.
// The View menu's list: each id once, in its order.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import "@earendil-works/p4/v1";
import type { HostedThingProps } from "../thing-page.ts";
import {
	type HomeFacts,
	type InheritedApp,
	orderHome,
	orderParty,
	orderThing,
	orderWorkspace,
	type WorkspaceFacts,
	workspaceChoices,
} from "../view-order.ts";
import type { HomeEntry, HostedEntry, PersonEntry, WorkspaceEntry } from "../views.ts";

/** A view entry with `view` as its id. */
function entry<P>(view: string, nests = true): HostedEntry<P> {
	return {
		view,
		title: { namespace: "test", key: view, params: [] },
		View: () => null,
		route: undefined,
		area: "main",
		nests,
		shows: undefined,
	};
}

const ADMIN = entry<never>("things.admin", false) as WorkspaceEntry;
const WIDE = entry<never>("test.wide") as WorkspaceEntry;
const OWN = entry<never>("test.own") as WorkspaceEntry;
const APP = entry<never>("test.app") as WorkspaceEntry;

/** A workspace's facts, `over` replacing some. */
function facts(over: Partial<WorkspaceFacts> = {}): WorkspaceFacts {
	return { asked: undefined, opensWith: null, wide: [ADMIN, WIDE], own: [OWN], app: { kind: "none" }, ...over };
}

const SHOWN: InheritedApp = { kind: "app", entry: APP, shown: true };

/** The id an order picked, `settings`, `none` or `loading`. */
function picked(ordered: { readonly kind: string; readonly entry?: { readonly view: string } }): string {
	return ordered.entry?.view ?? ordered.kind;
}

describe("the order of a workspace at the page level", () => {
	it("takes each step over the ones after it", () => {
		const all = facts({ asked: "test.wide", opensWith: "things.admin", app: SHOWN });
		assert.equal(picked(orderWorkspace(all, "page")), "test.wide");
		assert.equal(picked(orderWorkspace({ ...all, asked: undefined }, "page")), "things.admin");
		assert.equal(picked(orderWorkspace({ ...all, asked: undefined, opensWith: null }, "page")), "test.app");
		assert.equal(picked(orderWorkspace(facts(), "page")), "test.own");
		assert.equal(picked(orderWorkspace(facts({ own: [] }), "page")), "settings");
	});

	it("marks the inherited app as one, run through the app route", () => {
		const ordered = orderWorkspace(facts({ app: SHOWN }), "page");
		assert.deepEqual(ordered.kind === "view" && [ordered.entry.view, ordered.app], ["test.app", true]);
	});

	it("skips an inherited app that doesn't show the workspace, and an asked id not offered", () => {
		const hidden: InheritedApp = { kind: "app", entry: APP, shown: false };
		assert.equal(picked(orderWorkspace(facts({ app: hidden }), "page")), "test.own");
		assert.equal(picked(orderWorkspace(facts({ asked: "test.app", app: hidden }), "page")), "test.own");
		assert.equal(picked(orderWorkspace(facts({ asked: "gone.view", opensWith: "gone.too" }), "page")), "test.own");
	});

	it("waits while the inherited app is loading", () => {
		assert.equal(picked(orderWorkspace(facts({ app: { kind: "loading" } }), "page")), "loading");
	});
});

describe("the order inside a host", () => {
	it("doesn't pick the inherited app, which an asked id may still name", () => {
		assert.equal(picked(orderWorkspace(facts({ app: SHOWN }), "tab")), "test.own");
		assert.equal(picked(orderWorkspace(facts({ app: SHOWN, asked: "test.app" }), "tab")), "test.app");
	});

	it("skips a view that never nests at every step", () => {
		const admin = facts({ asked: "things.admin", opensWith: "things.admin", own: [ADMIN, OWN] });
		assert.equal(picked(orderWorkspace(admin, "tab")), "test.own");
		assert.equal(picked(orderWorkspace(facts({ own: [ADMIN] }), "tab")), "settings");
	});
});

describe("the View menu's list", () => {
	it("offers the all-workspace views, the own, the inherited app where shown, each id once", () => {
		const offered = workspaceChoices(facts({ own: [OWN, WIDE], app: SHOWN }), "page");
		assert.deepEqual(
			offered?.map(({ entry: { view } }) => view),
			["things.admin", "test.wide", "test.own", "test.app"],
		);
		assert.deepEqual(
			workspaceChoices(facts({ app: SHOWN }), "tab")?.map(({ entry: { view } }) => view),
			["test.wide", "test.own", "test.app"],
		);
		assert.equal(workspaceChoices(facts({ app: { kind: "loading" } }), "page"), undefined);
	});
});

describe("the order of a thing", () => {
	const own = entry<HostedThingProps>("notes.notes");
	const other = entry<HostedThingProps>("notes.full");
	const shared = entry<HostedThingProps>("machines.status");

	it("takes asked, Opens with, its kind's first, its interface's first, Settings", () => {
		const thing = { asked: "machines.status", opensWith: "notes.full", own: [own, other], shared: [shared] };
		assert.equal(picked(orderThing(thing)), "machines.status");
		assert.equal(picked(orderThing({ ...thing, asked: undefined })), "notes.full");
		assert.equal(picked(orderThing({ ...thing, asked: undefined, opensWith: null })), "notes.notes");
		assert.equal(
			picked(orderThing({ asked: undefined, opensWith: null, own: [], shared: [shared] })),
			"machines.status",
		);
		assert.equal(picked(orderThing({ asked: undefined, opensWith: null, own: [], shared: [] })), "settings");
	});
});

describe("the order of a person or a group", () => {
	it("takes the asked one where registered, else the first, else none", () => {
		const views = [entry<never>("people.person") as PersonEntry, entry<never>("people.card") as PersonEntry];
		assert.equal(picked(orderParty({ asked: "people.card", views })), "people.card");
		assert.equal(picked(orderParty({ asked: "gone", views })), "people.person");
		assert.equal(picked(orderParty({ asked: undefined, views: [] })), "none");
	});
});

/** A home view with `view` as its id. */
function home(view: string): HomeEntry {
	return { view, title: { namespace: "test", key: view, params: [] }, View: () => null, route: undefined };
}

/** Home views as the registry composes them: by id, in plugin order. */
function byId(...entries: readonly HomeEntry[]): ReadonlyMap<string, { readonly value: HomeEntry }> {
	return new Map(entries.map((value) => [value.view, { value }]));
}

describe("the order of home", () => {
	const views = byId(home("things.admin"), home("apps.switcher"));
	const of = (over: Partial<HomeFacts>) =>
		picked(orderHome({ asked: undefined, installDefault: null, views, ...over }));

	it("takes the asked one, then the install's default, then the first by plugin name", () => {
		assert.equal(of({ asked: "apps.switcher", installDefault: "things.admin" }), "apps.switcher");
		assert.equal(of({ installDefault: "apps.switcher" }), "apps.switcher");
		assert.equal(of({}), "things.admin");
	});

	it("skips an asked id and a default no home view has", () => {
		assert.equal(of({ asked: "gone", installDefault: "apps.switcher" }), "apps.switcher");
		assert.equal(of({ asked: "gone", installDefault: "gone" }), "things.admin");
	});

	it("waits for the install's default only without a valid asked view", () => {
		assert.equal(of({ asked: "apps.switcher", installDefault: undefined }), "apps.switcher");
		assert.equal(of({ installDefault: undefined }), "loading");
		assert.equal(of({ asked: "gone", installDefault: undefined }), "loading");
	});

	it("is none with no home view, whatever the address and the default name", () => {
		assert.equal(picked(orderHome({ asked: "things.admin", installDefault: "things.admin", views: byId() })), "none");
	});

	// Astra, rw-1254h round 1, should 4: each step is one keyed read, never a walk of the home views.
	it("reads the home views by id: no other entry is looked at", () => {
		let reads = 0;
		const counted = (view: string): HomeEntry => ({
			get view() {
				reads += 1;
				return view;
			},
			title: { namespace: "test", key: view, params: [] },
			View: () => null,
			route: undefined,
		});
		const many = new Map(
			Array.from({ length: 100 }, (_, i) => [`home.${i}`, { value: counted(`home.${i}`) }] as const),
		);
		const asked = orderHome({ asked: "home.99", installDefault: null, views: many });
		const fallback = orderHome({ asked: "gone", installDefault: "home.42", views: many });
		const first = orderHome({ asked: undefined, installDefault: null, views: many });
		assert.equal(reads, 0);
		// Compared by identity (`Object.is`): no comparison reads an id either.
		assert.equal(asked.kind === "shown" ? asked.entry : undefined, many.get("home.99")?.value);
		assert.equal(fallback.kind === "shown" ? fallback.entry : undefined, many.get("home.42")?.value);
		assert.equal(first.kind === "shown" ? first.entry : undefined, many.get("home.0")?.value);
	});
});
