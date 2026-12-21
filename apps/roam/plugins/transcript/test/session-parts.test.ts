// What plugins add to a session view (`session-parts.ts`, `sidePart`): the registry's value is every contribution's
// parts in plugin order; a `part` contributed twice, by another plugin or in one contribution, keeps the first and is
// reported naming both plugins; `sidePart` registers an entry by its token (its part the token's), hosts its component
// over the piece a host passes, parsed by the entry's own shape (none: the value is `undefined`), formats a value of the
// token's type into a piece (`pieceOf`), and keeps one value type from the token to the entry, its host and its
// opener: a token, component or shape of two types, a value-reading component with no shape, a host feeding a route
// value and an open at a value of another type don't compile.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { RegistryConflict, RegistryTable } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { DescriptionIcon, plugin, type RouteShape, type ViewRoute } from "@earendil-works/pi-roam/v1/web";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { type SessionPart, type SessionSide, type SidePartProps, sidePart } from "../contract.web.ts";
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
function Named({ route, conversation }: SidePartProps<string>) {
	return createElement("p", {
		"data-named": route.value,
		"data-inner": route.inner.join("/"),
		"data-conversation": conversation,
	});
}

/** A side entry's component with no piece of its own. */
function Bare({ route }: SidePartProps<undefined>) {
	return createElement("p", { "data-bare": String(route.value) });
}

/** The test plugins' side entries' tokens: a name's piece (`b.pane`), and no piece (`c.bare`). */
const B_PANE = plugin("b").sidePart<string>("pane");
const C_BARE = plugin("c").sidePart<undefined>("bare");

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
			["b", [sidePart({ token: B_PANE, title, icon: DescriptionIcon, component: Named, route: named })]],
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

	it("make a side entry that hosts its component over its piece, parsed by its own shape, for the view's conversation", () => {
		const entry = sidePart({ token: B_PANE, title, icon: DescriptionIcon, component: Named, route: named });
		assert.equal(entry.slot, "side");
		if (entry.slot !== "side") return;
		assert.deepEqual([entry.part, entry.title, entry.icon], ["b.pane", title, DescriptionIcon]);
		const host = (part: SessionPart, piece: readonly string[]) =>
			part.slot === "side"
				? renderToStaticMarkup(
						createElement(part.component, {
							session,
							conversation: ids.conversation("7"),
							piece,
							onPiece: () => undefined,
						}),
					)
				: "";
		assert.equal(
			host(entry, ["notes", "more"]),
			'<p data-named="notes" data-inner="more" data-conversation="7"></p>',
		);
		assert.equal(
			host(entry, []),
			'<p data-named="start" data-inner="" data-conversation="7"></p>',
			"the shape's start",
		);
		assert.deepEqual(entry.pieceOf("notes"), ["notes"], "a value of the token's type as its piece");
		const bare = sidePart({ token: C_BARE, title, icon: DescriptionIcon, component: Bare });
		assert.equal(host(bare, []), '<p data-bare="undefined"></p>', "no shape: no value");
		assert.deepEqual(bare.slot === "side" ? bare.pieceOf(undefined) : undefined, [], "no shape: no piece");
	});

	it("keep one value type from the token to the entry, its host and its opener (types only)", () => {
		// A component and a shape of two route types: the pair doesn't compile.
		const numbered: RouteShape<number> = { parse: () => ({ value: 0, inner: [] }), format: (n) => [String(n)] };
		// @ts-expect-error a `SidePartProps<string>` component with a `RouteShape<number>`
		sidePart({ token: B_PANE, title, icon: DescriptionIcon, component: Named, route: numbered });
		const D_PANE = plugin("d").sidePart<number>("pane");
		// @ts-expect-error a token of `number` with a component and a shape of `string`
		sidePart({ token: D_PANE, title, icon: DescriptionIcon, component: Named, route: named });
		// @ts-expect-error a component reading a value needs the shape that parses it (none: the value is `undefined`)
		sidePart({ token: C_BARE, title, icon: DescriptionIcon, component: Named });
		const entry = sidePart({ token: B_PANE, title, icon: DescriptionIcon, component: Named, route: named });
		if (entry.slot !== "side") return;
		const fed: ViewRoute<number> = { value: 42, inner: [], go: () => undefined, replace: () => undefined };
		// @ts-expect-error a host passes the piece's segments, never a route value of its own
		createElement(entry.component, { session, piece: [], onPiece: () => undefined, route: fed });
		const opens = (side: SessionSide) => {
			side.open(B_PANE, "notes", { focus: false });
			// @ts-expect-error an entry opens at a value of its token's type
			side.open(B_PANE, 42);
		};
		assert.equal(typeof opens, "function");
	});
});
