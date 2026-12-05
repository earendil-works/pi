// Who may's lines (`who-may.ts`): ordered by `rank` (Everyone here, then Agents, then every other party), then the
// folded label, then the key; a cell carries `others` (another route gives the tick) beside its own value.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Cell, type Line, LineOrder, type PartyKey } from "@earendil-works/p4/v1";
import { checkValue } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { AGENTS, EVERYONE, partyKey } from "../contract.ts";

const line = (key: PartyKey, rank: number, sort: string): Line => ({
	party: { kind: "everyone" },
	partyKey: key,
	rank,
	label: sort,
	unnamed: false,
	sort,
	cells: {},
});

describe("who may's lines", () => {
	it("come Everyone here, Agents, then by label and key", () => {
		const lines = [
			line(partyKey({ kind: "person", person: ids.person("b") }), 2, "a"),
			line(AGENTS, 1, "agents"),
			line(partyKey({ kind: "person", person: ids.person("a") }), 2, "a"),
			line(EVERYONE, 0, "everyone"),
		];
		assert.deepEqual(
			lines.sort((a, b) => LineOrder.compare(a, b)).map(({ partyKey }) => partyKey),
			[
				"everyone",
				"agents",
				partyKey({ kind: "person", person: ids.person("a") }),
				partyKey({ kind: "person", person: ids.person("b") }),
			],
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
