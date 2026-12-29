// How the coding app's registries compose (`registries.ts`): one array per facet, in Chord's plugin order; sections,
// actions, row extensions and settings sections by `order`, ties in plugin order, a section's part, an action's or an
// extension's id contributed twice reported and the first kept;
// row looks a map by kind, the first in plugin order winning and a second reported.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { RegistryConflict } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { CodingRailRow, CodingRailRowExtension, CodingRailSection, RailAction } from "../contract.web.ts";
import { messages } from "../messages.ts";
import { composeActions, composeRowExtensions, composeRows, composeSections } from "../registries.ts";

/** A stand-in component. */
const Stub = () => null;

/** A body section `part` at `order`. */
const section = (part: string, order: number): CodingRailSection => ({ slot: "body", part, order, component: Stub });

/** The table of `entries` by plugin, in that (plugin) order. */
function table<T>(...entries: readonly (readonly [string, readonly T[]])[]) {
	return entries.map(([plugin, value]) => ({ plugin, version: 1, value }));
}

/** A compose context recording what it reports. */
function reporting() {
	const reported: RegistryConflict[] = [];
	return { reported, context: { report: (conflict: RegistryConflict) => reported.push(conflict) } };
}

describe("the coding app's registries", () => {
	it("orders rail sections by order, ties in plugin order, across every facet's array", () => {
		const { reported, context } = reporting();
		const composed = composeSections(
			table(
				["acme-pins", [section("acme.pins.pinned", 20), section("acme.pins.late", 50)]],
				["coding", [section("pi.coding.pinned-section", 10), section("pi.coding.places", 50)]],
			),
			context,
		);
		assert.deepEqual(
			composed.map((one) => one.part),
			["pi.coding.pinned-section", "acme.pins.pinned", "acme.pins.late", "pi.coding.places"],
		);
		assert.deepEqual(reported, []);
	});

	it("reports a section's part contributed twice and keeps the first", () => {
		const { reported, context } = reporting();
		const composed = composeSections(
			table(["a", [section("x.one", 10)]], ["b", [section("x.one", 5), section("x.two", 1)]]),
			context,
		);
		assert.deepEqual(
			composed.map((one) => [one.part, one.order]),
			[
				["x.two", 1],
				["x.one", 10],
			],
		);
		assert.deepEqual(reported, [{ message: '"x.one" is contributed twice', plugins: ["a", "b"] }]);
	});

	it("does the same for row extensions", () => {
		const extension = (id: string, order: number): CodingRailRowExtension => ({
			id,
			order,
			appliesTo: () => true,
			before: Stub,
		});
		const { reported, context } = reporting();
		const composed = composeRowExtensions(
			table(["a", [extension("a.around", 20)]], ["b", [extension("b.around", 10), extension("a.around", 15)]]),
			context,
		);
		assert.deepEqual(
			composed.map((one) => [one.id, one.order]),
			[
				["b.around", 10],
				["a.around", 20],
			],
		);
		assert.deepEqual(reported, [{ message: '"a.around" is contributed twice', plugins: ["a", "b"] }]);
	});

	it("does the same for actions", () => {
		const action = (id: string, order: number): RailAction => ({
			id,
			order,
			title: messages.message("open"),
			run: async () => {},
		});
		const { reported, context } = reporting();
		assert.deepEqual(
			composeActions(table(["a", [action("a.b", 60)]], ["b", [action("b.c", 55), action("a.b", 1)]]), context).map(
				(one) => one.id,
			),
			["b.c", "a.b"],
		);
		assert.equal(reported.length, 1);
	});

	it("keys row looks by kind, the first in plugin order winning, a second reported", () => {
		const kind = ids.kind("acme.boards.board");
		const first: CodingRailRow = { kind, icon: Stub };
		const second: CodingRailRow = { kind, line: Stub };
		const { reported, context } = reporting();
		const composed = composeRows(table(["acme-boards", [first]], ["other", [second]]), context);
		assert.equal(composed.get(kind), first);
		assert.deepEqual(reported, [
			{ message: 'rail rows of "acme.boards.board" are contributed twice', plugins: ["acme-boards", "other"] },
		]);
	});
});
