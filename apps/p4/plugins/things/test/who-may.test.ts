// Who may's lines (`who-may.ts`): ordered by `rank` (Everyone here, then Agents, then every other party), then the
// folded label, then the key; a cell carries `others` (another route gives the tick) beside its own value.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Cell, type Line, LineOrder } from "@earendil-works/p4/v1";
import { checkValue } from "@earendil-works/p4/v1/server";

const line = (key: string, rank: number, sort: string): Line => ({
	party: { kind: "everyone" },
	key,
	rank,
	label: sort,
	unnamed: false,
	sort,
	cells: {},
});

describe("who may's lines", () => {
	it("come Everyone here, Agents, then by label and key", () => {
		const lines = [
			line("person/b", 2, "a"),
			line("agents", 1, "agents"),
			line("person/a", 2, "a"),
			line("everyone", 0, "everyone"),
		];
		assert.deepEqual(
			lines.sort((a, b) => LineOrder.compare(a, b)).map(({ key }) => key),
			["everyone", "agents", "person/a", "person/b"],
		);
	});

	it("a cell says whether another route gives the tick", () => {
		const cell = {
			local: "given",
			effective: true,
			others: true,
			look: "given",
			next: ["withheld"],
			canTurn: { on: false, off: true },
		};
		assert.equal(checkValue(Cell, cell), undefined);
		const { others: _others, ...without } = cell;
		assert.notEqual(checkValue(Cell, without), undefined);
	});
});
