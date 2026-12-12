// What the page still draws (`drawnPage`, `page-view.ts`): a decided page draws itself; while the next address loads,
// the page drawn last, an app page only while the registry registers its app, re-resolved by id from the live
// registry (a replaced registration draws the new one, a removed one nothing), never an older copy; while the address
// an app page was drawn at turns unreadable in place, that app page the same way, but not for an open refused on the
// screen; and the very same object back where nothing changed. In a browser: `test/app-links.test.ts`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/p4/v1/testing";
import "@earendil-works/p4/v1";
import type { PathRow } from "@earendil-works/p4/v1";
import type { PageShown, RegisteredApp, RegisteredApps, Route } from "@earendil-works/p4/v1/web";
import { drawnPage } from "../../src/things/page-view.ts";

/** An app with id `id`, a registration of its own each call. */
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

const PI = ids.workspace("pi");
const LAB = ids.workspace("lab");
const LOADING: PageShown = { kind: "loading" };
const TARGET = { kind: "workspace", workspace: LAB } as const;
const ROWS: readonly PathRow[] = [PI, LAB].map((workspace) => ({
	workspace,
	kind: ids.kind("p4-test.place"),
	name: workspace,
	present: true,
	opensWith: null,
}));

/** An app page of `drawn` among `apps`, at the lab, with `piece`. */
function appPage(drawn: RegisteredApp, apps: RegisteredApps, piece: readonly string[] = []): PageShown {
	const choice = { kind: "app", app: drawn.app } as const;
	return {
		kind: "app",
		app: drawn,
		choice,
		root: null,
		apps,
		target: TARGET,
		path: ROWS,
		end: undefined,
		focus: TARGET,
		piece,
	};
}

/** The address an app page of `app` at the lab is drawn at. */
function routeOf(app: RegisteredApp): Route {
	return {
		kind: "target",
		path: [PI, LAB],
		target: TARGET,
		face: { kind: "app", app: app.app },
		piece: [],
		stray: false,
	};
}

const ELSEWHERE: Route = { kind: "me" };

describe("what the page still draws", () => {
	const lab = app("acme.lab.app");
	const apps = registered(lab);
	const last = appPage(lab, apps);

	it("draws a decided page", () => {
		const target: PageShown = { kind: "nothing" };
		assert.equal(drawnPage(target, last, ELSEWHERE, apps), target);
	});

	it("keeps the very page drawn last while the next address loads, nothing changed", () => {
		assert.equal(drawnPage(LOADING, last, ELSEWHERE, apps), last);
		const me: PageShown = { kind: "me" };
		assert.equal(drawnPage(LOADING, me, ELSEWHERE, apps), me);
	});

	it("re-resolves a kept app page by its id from the live registry: a new registry, then a replaced registration", () => {
		const other = app("acme.other.app");
		const more = registered(lab, other);
		const kept = drawnPage(LOADING, last, ELSEWHERE, more);
		assert.ok(kept.kind === "app" && kept.app === lab && kept.apps === more, "the live registry, the same app");
		assert.equal(drawnPage(LOADING, kept, ELSEWHERE, more), kept, "then the same object while nothing changes");
		const reloaded = app("acme.lab.app");
		const replaced = registered(reloaded);
		const again = drawnPage(LOADING, kept, ELSEWHERE, replaced);
		assert.ok(again.kind === "app" && again.app === reloaded && again.apps === replaced, "the new registration");
	});

	it("reads a reloaded registration's piece with its own shape: one it can't read draws its start", () => {
		const details = appPage(lab, apps, ["details"]);
		// The reloaded app has no segments of its own: the piece its old registration drew is none of its.
		const plain = app("acme.lab.app");
		const started = drawnPage(LOADING, details, ELSEWHERE, registered(plain));
		assert.ok(started.kind === "app" && started.app === plain);
		assert.deepEqual(started.piece, []);
		// One whose shape reads it keeps it.
		const shaped: RegisteredApp = {
			...app("acme.lab.app"),
			route: {
				parse: (segments) => ({ value: segments[0], inner: segments.slice(1) }),
				format: (value) => (value === undefined ? [] : [String(value)]),
			},
		};
		const kept = drawnPage(LOADING, details, ELSEWHERE, registered(shaped));
		assert.ok(kept.kind === "app" && kept.app === shaped);
		assert.deepEqual(kept.piece, ["details"]);
	});

	it("drops a kept app page whose app is no longer registered", () => {
		assert.equal(drawnPage(LOADING, last, ELSEWHERE, registered()), LOADING);
	});

	it("keeps an app page while the address it was drawn at turns unreadable in place, not for a refused open", () => {
		const unreadable: PageShown = { kind: "denied", refused: false };
		assert.equal(drawnPage(unreadable, last, routeOf(lab), apps), last);
		assert.equal(drawnPage(unreadable, last, ELSEWHERE, apps), unreadable, "another address: denied");
		const refused: PageShown = { kind: "denied", refused: true };
		assert.equal(drawnPage(refused, last, routeOf(lab), apps), refused);
	});

	it("keeps what was drawn while the apps load", () => {
		assert.equal(drawnPage(LOADING, last, ELSEWHERE, undefined), last);
	});
});
