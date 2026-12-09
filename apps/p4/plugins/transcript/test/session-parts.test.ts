// What plugins add to a session view (`session-parts.ts`, `sidePart`): the registry's value is every contribution's
// parts in plugin order; a `part` contributed twice, by another plugin or in one contribution, keeps the first and is
// reported naming both plugins; `sidePart` hosts its component over the piece a host passes, parsed by the entry's own
// shape (none: the value is `undefined`), and keeps a route's value of one type from the entry to its host: a pair of
// two types, a value-reading component with no shape and a host feeding a route value don't compile.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { RegistryConflict, RegistryTable } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import {
	DescriptionIcon,
	type RouteShape,
	type SessionPart,
	type SidePartProps,
	sidePart,
	type ViewRoute,
} from "@earendil-works/p4/v1/web";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { messages } from "../messages.ts";
import { composedSessionParts } from "../session-parts.ts";

const title = messages.message("sessionView");
const chip = () => null;

/** A route shape of one segment, a name. */
const named: RouteShape<string> = {
	parse: ([name = "start", ...inner]) => ({ value: name, inner }),
	format: (name) => [name],
};

/** A side entry's component typed for `named`'s routes: shows its value and what follows it. */
function Named({ route }: SidePartProps<string>) {
	return createElement("p", { "data-named": route.value, "data-inner": route.inner.join("/") });
}

/** A side entry's component with no piece of its own. */
function Bare({ route }: SidePartProps<undefined>) {
	return createElement("p", { "data-bare": String(route.value) });
}

/** The session the hosted entries are given. */
const session = ids.session("s");

/** The parts of `contributions` (plugin path, parts) composed in plugin order, and the conflicts reported. */
function compose(...contributions: readonly (readonly [string, readonly SessionPart[]])[]) {
	const table: RegistryTable<readonly SessionPart[]> = contributions.map(([plugin, value]) => ({
		plugin,
		version: 1,
		value,
	}));
	const reports: RegistryConflict[] = [];
	return { parts: composedSessionParts(table, (conflict) => reports.push(conflict)), reports };
}

describe("the session parts", () => {
	it("are every contribution's parts in plugin order", () => {
		const { parts, reports } = compose(
			["a", [{ slot: "header", part: "a.chip", component: chip }]],
			["b", [sidePart({ part: "b.pane", title, Icon: DescriptionIcon, component: Named, route: named })]],
			["c", [{ slot: "header", part: "c.chip", component: chip }]],
		);
		assert.deepEqual(
			parts.map((part) => part.part),
			["a.chip", "b.pane", "c.chip"],
		);
		assert.deepEqual(reports, []);
	});

	it("keep the first of a part contributed twice and report it, across plugins and in one contribution", () => {
		const { parts, reports } = compose(
			["a", [{ slot: "header", part: "x.chip", component: chip }]],
			[
				"b",
				[
					{ slot: "header", part: "x.chip", component: chip },
					{ slot: "header", part: "b.chip", component: chip },
					{ slot: "header", part: "b.chip", component: chip },
				],
			],
		);
		assert.deepEqual(
			parts.map((part) => part.part),
			["x.chip", "b.chip"],
			"each part once",
		);
		assert.deepEqual(reports, [
			{ message: `"x.chip" is contributed twice`, plugins: ["a", "b"] },
			{ message: `"b.chip" is contributed twice`, plugins: ["b", "b"] },
		]);
	});

	it("make a side entry that hosts its component over its piece, parsed by its own shape", () => {
		const entry = sidePart({ part: "b.pane", title, Icon: DescriptionIcon, component: Named, route: named });
		assert.equal(entry.slot, "side");
		if (entry.slot !== "side") return;
		assert.deepEqual([entry.part, entry.title, entry.Icon], ["b.pane", title, DescriptionIcon]);
		const host = (part: SessionPart, piece: readonly string[]) =>
			part.slot === "side"
				? renderToStaticMarkup(createElement(part.component, { session, piece, onPiece: () => undefined }))
				: "";
		assert.equal(host(entry, ["notes", "more"]), '<p data-named="notes" data-inner="more"></p>');
		assert.equal(host(entry, []), '<p data-named="start" data-inner=""></p>', "the shape's start");
		const bare = sidePart({ part: "c", title, Icon: DescriptionIcon, component: Bare });
		assert.equal(host(bare, []), '<p data-bare="undefined"></p>', "no shape: no value");
	});

	it("keep a route's value of one type from the entry to its host (types only)", () => {
		// A component and a shape of two route types: the pair doesn't compile.
		const numbered: RouteShape<number> = { parse: () => ({ value: 0, inner: [] }), format: (n) => [String(n)] };
		// @ts-expect-error a `SidePartProps<string>` component with a `RouteShape<number>`
		sidePart({ part: "d", title, Icon: DescriptionIcon, component: Named, route: numbered });
		// @ts-expect-error a component reading a value needs the shape that parses it (none: the value is `undefined`)
		sidePart({ part: "e", title, Icon: DescriptionIcon, component: Named });
		const entry = sidePart({ part: "f", title, Icon: DescriptionIcon, component: Named, route: named });
		if (entry.slot !== "side") return;
		const fed: ViewRoute<number> = { value: 42, inner: [], go: () => undefined, replace: () => undefined };
		// @ts-expect-error a host passes the piece's segments, never a route value of its own
		createElement(entry.component, { session, piece: [], onPiece: () => undefined, route: fed });
	});
});
