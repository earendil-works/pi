// The errors people's pages hit, kept on the server (`src/page-errors-store.ts`), over a stand-in of the published
// scripts' positions: an error goes to the plugin of its first frame in a plugin's script, a frame of the base passed
// over, none at all the page's own; its place, component and stack mapped; one entry per plugin, kind, message and
// place, another page's or another script's hit of it only counting, and a page's counts finding it by the raw key it
// was reported under; the newest 20 a plugin; a plugin's entries cleared when an apply publishes its script anew;
// each reporter at most 60 reports a minute, the rest dropped and counted; each new entry logged once; the view
// published only when it changed, unchanged rows the same objects.

import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import type { PagePosition } from "@earendil-works/chord/surfaces";
import type { PluginName, PluginPath } from "@earendil-works/pi-roam/v1";
import { callerKey } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { PageErrorReport, PageFrame } from "../src/page-errors.ts";
import { KEPT_PER_PLUGIN, PageErrorsStore, REPORTS_PER_MINUTE, type Reporter } from "../src/page-errors-store.ts";

/** Where the stand-in's scripts are: a plugin's own (`plugin/<name>.js`), the combined file, the base. */
const ORIGIN = "https://pi.test/_chord/web/";
const BASE = `${ORIGIN}base.abc.js`;
const COMBINED = `${ORIGIN}plugins.def.js`;

/**
 * The stand-in of the web surface's `pagePosition`: a plugin's own script maps its line and column as they are to
 * `web.tsx`; the combined file's lines 1-99 are `acme`'s, 100-199 `beta`'s (minus 99 and 199); the base maps nothing;
 * the function `Xc` is named `TitleBarView`, `Yd` `Row`.
 */
function position(url: string, line: number, column: number, fn?: string): PagePosition | undefined {
	const named = fn === undefined ? {} : fn in NAMES ? { name: NAMES[fn]! } : {};
	const own = /plugin\/([a-z]+)\.js$/.exec(url);
	if (own !== null) return { plugin: own[1]!, source: "web.tsx", line, column, ...named };
	if (url !== COMBINED) return undefined;
	const plugin = line < 100 ? "acme" : "beta";
	return { plugin, source: "web.tsx", line: line < 100 ? line : line - 99, column, ...named };
}

/** The original names of the minified functions. */
const NAMES: Record<string, string> = { Xc: "TitleBarView", Yd: "Row" };

/** A frame of `fn` at `url`'s `line`:`column`. */
function frame(fn: string, url: string, line: number, column = 5): PageFrame {
	return { fn, url, line, column };
}

/** A render error of `message` thrown in `frames`, with `components`, hit once. */
function error(message: string, frames: PageFrame[], components: PageFrame[] = []): PageErrorReport {
	return { kind: "render", message, frames, components, count: 1 };
}

/** Ann, an owner, and Leo, a guest. */
const ANN: Reporter = {
	by: { kind: "person", person: ids.person("ann") },
	key: callerKey({ kind: "person", person: ids.person("ann"), name: "Ann" }),
	name: "Ann",
	owner: true,
};
const LEO: Reporter = {
	by: { kind: "person", person: ids.person("leo") },
	key: callerKey({ kind: "person", person: ids.person("leo"), name: "Leo" }),
	name: "Leo",
	owner: false,
};

let store: PageErrorsStore;
let logged: string[];

beforeEach(() => {
	logged = [];
	store = new PageErrorsStore({
		position,
		nameOf: (path: PluginPath) => `acme.${path}` as PluginName,
		log: (line) => logged.push(line),
	});
});

/** The entries now. */
function rows() {
	return store.followed.value.errors;
}

describe("attribution", () => {
	it("goes to the plugin of the first frame in a plugin's script, a base frame passed over; none at all is the page's", () => {
		store.report(ANN, {
			page: "p1",
			errors: [
				error(
					"TypeError: count is undefined",
					[frame("h", BASE, 1, 900), frame("Xc", `${ORIGIN}plugin/acme.js`, 41, 22)],
					[frame("Yd", `${ORIGIN}plugin/beta.js`, 3), frame("Xc", `${ORIGIN}plugin/acme.js`, 40, 3)],
				),
				error("Error: the page's own", [frame("h", BASE, 2, 10)]),
			],
			counts: [],
			dropped: 0,
		});
		assert.deepEqual(
			rows().map(({ plugin, where, component, stack, by, name, owner }) => ({
				plugin,
				where,
				component,
				stack,
				by,
				name,
				owner,
			})),
			[
				{
					plugin: "acme",
					where: "web.tsx:41:22",
					// The innermost component in acme's script: beta's `Row` is another plugin's.
					component: "TitleBarView",
					stack: ["at h (/_chord/web/base.abc.js:1:900)", "at TitleBarView (acme/web.tsx:41:22)"],
					by: ANN.by,
					name: "Ann",
					owner: true,
				},
				{
					plugin: null,
					where: null,
					component: null,
					stack: ["at h (/_chord/web/base.abc.js:2:10)"],
					by: ANN.by,
					name: "Ann",
					owner: true,
				},
			],
		);
	});

	it("maps the combined file's frames through the plugin whose part holds the line", () => {
		store.report(LEO, {
			page: "p1",
			errors: [error("Error: beta broke", [frame("Qz", COMBINED, 150, 7)])],
			counts: [],
			dropped: 0,
		});
		assert.deepEqual(
			rows().map(({ plugin, where, by, owner }) => ({ plugin, where, by, owner })),
			[{ plugin: "beta", where: "web.tsx:51:7", by: LEO.by, owner: false }],
		);
	});
});

describe("entries", () => {
	it("are one per plugin, kind, message and place: another page or script only counts, a page's counts find theirs", () => {
		const thrown = error("TypeError: x", [frame("Xc", COMBINED, 41, 22)]);
		store.report(ANN, { page: "p1", errors: [thrown], counts: [], dropped: 0 });
		// The same place reached through acme's own script after an apply: the same entry.
		store.report(LEO, {
			page: "p2",
			errors: [{ ...thrown, frames: [frame("Xc", `${ORIGIN}plugin/acme.js`, 41, 22)], count: 2 }],
			counts: [],
			dropped: 0,
		});
		store.report(ANN, {
			page: "p1",
			counts: [{ kind: "render", message: "TypeError: x", frame: frame("Xc", COMBINED, 41, 22), count: 4 }],
			errors: [],
			dropped: 0,
		});
		assert.deepEqual(
			rows().map(({ plugin, count, pages, name }) => ({ plugin, count, pages, name })),
			[{ plugin: "acme", count: 7, pages: 2, name: "Ann" }],
		);
		assert.equal(logged.length, 1, "the entry is logged once");
		assert.match(logged[0]!, /^page error: acme\.acme: \(render\) TypeError: x at web\.tsx:41:22, from Ann$/);
	});

	it("keep the newest 20 of a plugin, the oldest going first", () => {
		for (let index = 0; index < KEPT_PER_PLUGIN + 2; index++) {
			store.report(ANN, {
				page: "p1",
				errors: [error(`Error: ${index}`, [frame("f", `${ORIGIN}plugin/acme.js`, index + 1)])],
				counts: [],
				dropped: 0,
			});
		}
		const messages = rows().map(({ message }) => message);
		assert.equal(messages.length, KEPT_PER_PLUGIN);
		assert.equal(messages[0], "Error: 2");
		assert.equal(messages.at(-1), `Error: ${KEPT_PER_PLUGIN + 1}`);
		// A count of an entry gone finds nothing.
		store.report(ANN, {
			page: "p1",
			errors: [],
			counts: [{ kind: "render", message: "Error: 0", frame: frame("f", `${ORIGIN}plugin/acme.js`, 1), count: 1 }],
			dropped: 0,
		});
		assert.equal(rows().length, KEPT_PER_PLUGIN);
	});

	it("of a plugin an apply published anew are cleared, the others' kept", () => {
		store.report(ANN, {
			page: "p1",
			errors: [
				error("Error: a", [frame("f", `${ORIGIN}plugin/acme.js`, 1)]),
				error("Error: b", [frame("f", `${ORIGIN}plugin/beta.js`, 1)]),
				error("Error: page", [frame("f", BASE, 1)]),
			],
			counts: [],
			dropped: 0,
		});
		store.published({ added: [], changed: ["acme"], removed: [] });
		assert.deepEqual(
			rows().map(({ plugin }) => plugin),
			["beta", null],
		);
		// The same error after it is new again.
		store.report(ANN, {
			page: "p1",
			errors: [error("Error: a", [frame("f", `${ORIGIN}plugin/acme.js`, 1)])],
			counts: [],
			dropped: 0,
		});
		assert.deepEqual(
			rows().map(({ plugin, count }) => ({ plugin, count })),
			[
				{ plugin: "beta", count: 1 },
				{ plugin: null, count: 1 },
				{ plugin: "acme", count: 1 },
			],
		);
		assert.equal(logged.length, 4);
	});

	it("are published only when they changed, an unchanged row the same object", () => {
		store.report(ANN, {
			page: "p1",
			errors: [
				error("Error: a", [frame("f", `${ORIGIN}plugin/acme.js`, 1)]),
				error("Error: b", [frame("f", BASE, 1)]),
			],
			counts: [],
			dropped: 0,
		});
		const before = store.followed.value;
		store.published({ added: [], changed: ["zeta"], removed: [] });
		store.report(ANN, { page: "p1", errors: [], counts: [], dropped: 0 });
		assert.ok(store.followed.value === before, "nothing changed: the same view");
		store.report(ANN, {
			page: "p1",
			errors: [],
			counts: [{ kind: "render", message: "Error: b", frame: frame("f", BASE, 1), count: 1 }],
			dropped: 0,
		});
		const after = store.followed.value;
		assert.ok(after.errors[0] === before.errors[0], "acme's row kept");
		assert.equal(after.errors[1]!.count, 2);
	});
});

describe("reporters", () => {
	it("send at most 60 reports a minute each, the rest dropped and counted; the next minute they report again", (t) => {
		t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
		const one = (message: string) => ({
			page: "p1",
			errors: [error(message, [frame("f", BASE, 1)])],
			counts: [],
			dropped: 1,
		});
		for (let index = 0; index < REPORTS_PER_MINUTE; index++) store.report(LEO, one(`Error: ${index}`));
		store.report(LEO, one("Error: late"));
		// Another reporter is bounded on its own.
		store.report(ANN, one("Error: Ann's"));
		assert.equal(store.followed.value.dropped, REPORTS_PER_MINUTE + 2 + 1);
		assert.ok(!rows().some(({ message }) => message === "Error: late"));
		t.mock.timers.tick(60_000);
		store.report(LEO, one("Error: next minute"));
		assert.ok(rows().some(({ message }) => message === "Error: next minute"));
	});
});
