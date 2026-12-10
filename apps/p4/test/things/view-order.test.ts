// The view order (`view-order.ts`), which decides when no app draws: a workspace at the page level takes each step over
// the ones after it (the address's view, Opens with, its kind's own views, the all-workspace views offered on its kind,
// those offered on every kind, Settings); an asked id counts only where it is offered (a view offered on other kinds
// is not); inside a host a view that never nests is skipped at every step. A thing: asked, Opens with, its kind's
// first, its interface's first, Settings. A person or group: asked, the first, else none. The view choices (Opens
// with's list): each id once, in the order's order.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { KindName } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import "@earendil-works/p4/v1";
import type { HostedThingProps } from "../../src/things/thing-page.ts";
import {
	openedView,
	orderParty,
	orderThing,
	orderWorkspace,
	type WorkspaceFacts,
	workspaceChoices,
} from "../../src/things/view-order.ts";
import {
	type HostedEntry,
	type PersonEntry,
	type RegisteredWorkspaceViews,
	registeredWorkspaceViews,
	type WorkspaceEntry,
} from "../../src/things/views.ts";

/** A view entry with `view` as its id. */
function entry<P>(view: string, nests = true): HostedEntry<P> {
	return {
		view: ids.view(view),
		title: { namespace: "test", key: view, params: [] },
		View: () => null,
		route: undefined,
		area: "main",
		nests,
	};
}

/** A workspace view entry with `view` as its id, offered on `kinds` (none: every kind). */
function workspaceEntry(view: string, kinds?: readonly KindName[], nests = true): WorkspaceEntry {
	return { ...entry<never>(view, nests), kinds } as WorkspaceEntry;
}

const ADMIN = workspaceEntry("test.solo", undefined, false);
const WIDE = workspaceEntry("test.wide");
const FOR_KIND = workspaceEntry("test.for-kind", [ids.kind("test.kind")]);
const ELSEWHERE = workspaceEntry("test.elsewhere", [ids.kind("test.other")]);
const OWN = { ...entry<never>("test.own"), kinds: undefined } as WorkspaceEntry;

/** The all-workspace views `entries`, as the registry composes them. */
function wideOf(entries: readonly WorkspaceEntry[]): RegisteredWorkspaceViews {
	return registeredWorkspaceViews(new Map(entries.map((value) => [value.view, { value, plugin: "test" }])));
}

/** A workspace's facts (of kind `test.kind`), `over` replacing some. */
function facts(over: Partial<WorkspaceFacts> = {}): WorkspaceFacts {
	return {
		asked: undefined,
		opensWith: null,
		kind: ids.kind("test.kind"),
		wide: wideOf([ADMIN, WIDE, FOR_KIND, ELSEWHERE]),
		own: [OWN],
		...over,
	};
}

/** The id an order picked, `settings` or `none`. */
function picked(ordered: { readonly kind: string; readonly entry?: { readonly view: string } }): string {
	return ordered.entry?.view ?? ordered.kind;
}

describe("the order of a workspace at the page level", () => {
	it("takes each step over the ones after it", () => {
		const all = facts({ asked: "test.wide", opensWith: "test.solo" });
		assert.equal(picked(orderWorkspace(all, "page")), "test.wide");
		assert.equal(picked(orderWorkspace({ ...all, asked: undefined }, "page")), "test.solo");
		assert.equal(picked(orderWorkspace(facts(), "page")), "test.own");
		assert.equal(picked(orderWorkspace(facts({ own: [] }), "page")), "test.for-kind");
		assert.equal(
			picked(orderWorkspace(facts({ own: [], wide: wideOf([ADMIN, WIDE, ELSEWHERE]) }), "page")),
			"test.solo",
		);
		assert.equal(picked(orderWorkspace(facts({ own: [], wide: wideOf([]) }), "page")), "settings");
	});

	it("skips an asked id not offered here: not installed, or offered on other kinds only", () => {
		assert.equal(picked(orderWorkspace(facts({ asked: "gone.view", opensWith: "gone.too" }), "page")), "test.own");
		assert.equal(picked(orderWorkspace(facts({ asked: "test.elsewhere" }), "page")), "test.own");
	});
});

describe("a workspace opening with an app", () => {
	it("chooses no view of its own: the order falls back as with none chosen", () => {
		const app = openedView({ kind: "app", app: ids.view("test.app") });
		assert.equal(app, null);
		assert.equal(openedView({ kind: "view", view: ids.view("test.solo") }), "test.solo");
		assert.deepEqual(
			picked(orderWorkspace(facts({ opensWith: app }), "page")),
			picked(orderWorkspace(facts(), "page")),
		);
	});
});

describe("the order inside a host", () => {
	it("skips a view that never nests at every step", () => {
		const admin = facts({ asked: "test.solo", opensWith: "test.solo", own: [ADMIN, OWN] });
		assert.equal(picked(orderWorkspace(admin, "tab")), "test.own");
		assert.equal(picked(orderWorkspace(facts({ own: [ADMIN], wide: wideOf([ADMIN]) }), "tab")), "settings");
	});
});

describe("the view choices", () => {
	it("offers its kind's own views, those offered on its kind, those on every kind, each id once", () => {
		const offered = workspaceChoices(facts({ own: [OWN, WIDE] }), "page");
		assert.deepEqual(
			offered.map(({ view }) => view),
			["test.own", "test.wide", "test.for-kind", "test.solo"],
		);
		assert.deepEqual(
			workspaceChoices(facts(), "tab").map(({ view }) => view),
			["test.own", "test.for-kind", "test.wide"],
		);
	});
});

describe("the order of a thing", () => {
	const own = entry<HostedThingProps>("pi.notes.notes");
	const other = entry<HostedThingProps>("notes.full");
	const shared = entry<HostedThingProps>("machines.status");

	it("takes asked, Opens with, its kind's first, its interface's first, Settings", () => {
		const thing = { asked: "machines.status", opensWith: "notes.full", own: [own, other], shared: [shared] };
		assert.equal(picked(orderThing(thing)), "machines.status");
		assert.equal(picked(orderThing({ ...thing, asked: undefined })), "notes.full");
		assert.equal(picked(orderThing({ ...thing, asked: undefined, opensWith: null })), "pi.notes.notes");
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
