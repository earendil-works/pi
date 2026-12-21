// The rule of the page's `Components` registry (`src/web/components.ts`, target §18): per token, a declared override
// (`replaces`) wins whatever its place in plugin order, with no report; a second override is reported and the first
// kept; with no override the first plain entry wins and a second plain one is reported; an override's plugin gone, the
// plain entry applies again. The browser side (a token rendering the override) is `web.test.ts`'s.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { RegistryConflict, RegistryTable } from "@earendil-works/pi-roam/v1";
import { componentOf, plugin } from "@earendil-works/pi-roam/v1/web";
import type { ComponentEntry } from "@earendil-works/pi-roam/v1/web/kit";
import { composedComponents } from "../src/web/components.ts";

const Token = plugin("roam-test-owner").component<{ readonly label: string }>("token");
const owned = () => null;
const swapped = () => null;
const other = () => null;

/** A table of `contributions` (plugin path, entries), in plugin order as Chord gives it. */
function table(...contributions: readonly (readonly [string, readonly ComponentEntry[]])[]) {
	const rows: RegistryTable<readonly ComponentEntry[]> = contributions.map(([plugin, value]) => ({
		plugin,
		version: 1,
		value,
	}));
	return rows;
}

/** The composed implementation of `Token` and the conflicts reported. */
function compose(rows: RegistryTable<readonly ComponentEntry[]>) {
	const reports: RegistryConflict[] = [];
	const value = composedComponents(rows, (conflict) => reports.push(conflict));
	return { item: value.get(Token.name), reports };
}

describe("the components' rule", () => {
	it("takes an override after the owner in plugin order, with no report", () => {
		const { item, reports } = compose(
			table(["owner", [componentOf(Token, owned)]], ["zz-terse", [componentOf(Token, swapped, { replaces: true })]]),
		);
		assert.equal(item?.value.component, swapped, "the override wins after its owner");
		assert.equal(item?.plugin, "zz-terse");
		assert.deepEqual(reports, []);
	});

	it("reports a second override and keeps the first in plugin order", () => {
		const { item, reports } = compose(
			table(
				["a-terse", [componentOf(Token, swapped, { replaces: true })]],
				["owner", [componentOf(Token, owned)]],
				["b-terse", [componentOf(Token, other, { replaces: true })]],
			),
		);
		assert.equal(item?.value.component, swapped);
		assert.deepEqual(reports, [{ message: `"${Token.name}" is contributed twice`, plugins: ["a-terse", "b-terse"] }]);
	});

	it("keeps the first plain entry and reports a second, as before", () => {
		const { item, reports } = compose(
			table(["a-plain", [componentOf(Token, owned)]], ["b-plain", [componentOf(Token, other)]]),
		);
		assert.equal(item?.value.component, owned);
		assert.deepEqual(reports, [{ message: `"${Token.name}" is contributed twice`, plugins: ["a-plain", "b-plain"] }]);
	});

	it("falls back to the plain entry once the override's plugin is gone", () => {
		const rows = table(
			["owner", [componentOf(Token, owned)]],
			["zz-terse", [componentOf(Token, swapped, { replaces: true })]],
		);
		assert.equal(compose(rows).item?.value.component, swapped);
		const { item, reports } = compose(rows.slice(0, 1));
		assert.equal(item?.value.component, owned);
		assert.deepEqual(reports, []);
	});
});
