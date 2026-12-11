// Share's pure rules (`share-order.ts`, `invite-preview.ts`; target §11, §14, §18), as tables: the rows' order (owners
// first, then by role, then named parties by name, unnamed agents last; the people here first where known), who stops
// coming in when a place goes Private (rows from above the World says keep nothing once it is Private), when a row's
// menu offers Use inherited (a row of the party's own here), and the invite preview's words (the World's answer named
// per listed thing, ticks lowest rung first).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import "@earendil-works/p4/v1";
import type { Rung, ShareRow, ThingListRow } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { previewLines } from "../invite-preview.ts";
import type { KindView } from "../kinds-view.ts";
import { hereFirst, inheritedChoice, isHere, leavingOnPrivate, shareOrder } from "../share-order.ts";

const P = ids.workspace("p");

/** A share row named `name`, its other fields as given. */
function row(name: string, fields: Partial<ShareRow> = {}): ShareRow {
	return {
		partyKey: `person/${name}` as ShareRow["partyKey"],
		party: { kind: "person", person: ids.person(name) },
		name,
		unnamed: false,
		role: "editor",
		extras: [],
		from: null,
		by: { kind: "removed" },
		set: "editor",
		rowHere: true,
		inherited: null,
		whenPrivate: "editor",
		opens: true,
		owner: false,
		...fields,
	};
}

describe("Share's order", () => {
	it("puts the owners first, then named parties by name, unnamed agents last", () => {
		const rows = [
			row("Zoe"),
			row("", { unnamed: true, partyKey: "agent/s1" as ShareRow["partyKey"] }),
			row("ann"),
			row("Owner", { owner: true }),
			row("Bob"),
		];
		assert.deepEqual(
			[...rows].sort(shareOrder).map((each) => each.name || "an agent"),
			["Owner", "ann", "Bob", "Zoe", "an agent"],
			"Share's rows in their order",
		);
	});
});

describe("Share's order by role, and with who is here", () => {
	it("puts the owners first, then Admin, Editor, Participant, Viewer, each by name", () => {
		const rows = [
			row("Vic", { role: "viewer" }),
			row("Ada", { role: "admin" }),
			row("Pat", { role: "participant" }),
			row("Owner", { owner: true, role: "editor" }),
			row("Eve", { role: "editor" }),
			row("Abe", { role: "participant" }),
		];
		assert.deepEqual(
			[...rows].sort(shareOrder).map((each) => each.name),
			["Owner", "Ada", "Eve", "Abe", "Pat", "Vic"],
		);
	});

	it("puts the people here first, each part in Share's order", () => {
		const rows = [row("Ada", { role: "admin" }), row("Vic", { role: "viewer" }), row("Pat", { role: "participant" })];
		const here = new Set([ids.person("Vic"), ids.person("Pat")]);
		assert.deepEqual(
			[...rows].sort(hereFirst(here)).map((each) => [each.name, isHere(each, here)]),
			[
				["Pat", true],
				["Vic", true],
				["Ada", false],
			],
		);
	});
});

describe("who stops coming in when a place goes Private", () => {
	const CASES: readonly { readonly row: ShareRow; readonly leaves: boolean }[] = [
		{ row: row("Here"), leaves: false },
		{ row: row("Above", { from: P, whenPrivate: "none" }), leaves: true },
		{ row: row("Kept by a group here", { from: P, whenPrivate: "viewer" }), leaves: false },
		{ row: row("Admin above", { from: P, role: "admin", whenPrivate: "admin" }), leaves: false },
	];
	for (const { row: each, leaves } of CASES)
		it(`${each.name}: ${leaves ? "stops" : "stays"}`, () => {
			assert.equal(leavingOnPrivate([each]).length === 1, leaves, "whether going Private stops the row");
		});
});

describe("Use inherited", () => {
	it("is offered with the party's own row here and something from above, never without a row of its own here", () => {
		const inherited = { role: "editor", from: P } as const;
		assert.deepEqual(inheritedChoice(row("Here", { inherited })), inherited);
		assert.equal(
			inheritedChoice(row("Decided by a group here", { rowHere: false, inherited })),
			null,
			"no Use inherited without a row of its own here",
		);
		assert.equal(inheritedChoice(row("Alone")), null);
	});
});

/** A kind of `ticks` (name, lowest rung for people), each for people. */
function kind(name: string, ticks: Readonly<Record<string, Rung>>): KindView {
	return {
		name: ids.kind(name),
		plugin: ids.plugin("test.kinds"),
		version: 1,
		ticks: Object.entries(ticks).map(([tick, rung]) => ({
			name: tick,
			label: { namespace: "test", key: tick, params: [] },
			for: "people",
			atLeast: { people: { rung, roles: [] }, agents: { rung, roles: [] } },
			gives: [],
		})),
		make: null,
		roles: [],
		override: false,
		onePerPlace: false,
		implements: ids.kind(""),
		served: [],
	};
}

/** A things-list row of `kind`, from `from` (`null`: here). */
function thing(name: string, kindName: string, from: typeof P | null, hidden = false): ThingListRow {
	return {
		thing: ids.thing(name),
		kind: ids.kind(kindName),
		implements: ids.kind(""),
		name,
		view: null,
		from,
		level: from === null ? 1 : 0,
		hidden,
		available: true,
		letIn: true,
		fixed: false,
		shares: false,
		ticks: [],
	};
}

describe("the invite preview's words", () => {
	const KINDS = {
		"t.notes": kind("t.notes", { read: "viewer", write: "participant" }),
		"t.defaults": kind("t.defaults", { edit: "editor", read: "viewer" }),
	};
	const ROWS = [thing("Plan", "t.notes", null), thing("Rules", "t.defaults", null), thing("Unknown", "t.gone", null)];
	it("names each thing the World's answer gives ticks on, lowest rung first; a thing not listed or of no known kind left out", () => {
		const lines = previewLines(ROWS, KINDS, [
			{ thing: ids.thing("Rules"), ticks: ["read", "edit"] },
			{ thing: ids.thing("Plan"), ticks: ["read"] },
			{ thing: ids.thing("Unknown"), ticks: ["read"] },
			{ thing: ids.thing("Not listed"), ticks: ["read"] },
		]).map(({ row: each, ticks }) => `${each.name}: ${ticks.map((tick) => tick.name).join(", ")}`);
		assert.deepEqual(lines, ["Plan: read", "Rules: read, edit"], "the preview's lines");
	});
});
