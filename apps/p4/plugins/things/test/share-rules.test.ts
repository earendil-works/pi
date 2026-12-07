// Share's pure rules (`share-order.ts`, `invite-preview.ts`; target §11, §14, §18), as tables: the rows' order (owners
// first, then named parties by name, unnamed agents last), who stops coming in when a place goes Private (rows from
// above that aren't Admin's), when a row's menu offers Use inherited, and the invite preview per thing (a link to the
// place gives its rung on things living here and at most Participant's on things from above; a link to one thing its
// rung there alone; hidden rows and things given nothing left out; ticks lowest rung first).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import "@earendil-works/p4/v1";
import type { Rung, ShareRow, ThingListRow } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { invitePreview, previewTables } from "../invite-preview.ts";
import type { KindView } from "../kinds-view.ts";
import { inheritedChoice, leavingOnPrivate, shareOrder } from "../share-order.ts";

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
		inherited: null,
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

describe("who stops coming in when a place goes Private", () => {
	const CASES: readonly { readonly row: ShareRow; readonly leaves: boolean }[] = [
		{ row: row("Here"), leaves: false },
		{ row: row("Above", { from: P }), leaves: true },
		{ row: row("Viewer above", { from: P, role: "viewer" }), leaves: true },
		{ row: row("Admin above", { from: P, role: "admin" }), leaves: false },
		{ row: row("Owner", { from: P, role: "admin", owner: true }), leaves: false },
	];
	for (const { row: each, leaves } of CASES)
		it(`${each.name}: ${leaves ? "stops" : "stays"}`, () => {
			assert.equal(leavingOnPrivate([each]).length === 1, leaves, "whether going Private stops the row");
		});
});

describe("Use inherited", () => {
	it("is offered with a row here and something from above, never for a row from above or nothing inherited", () => {
		const inherited = { role: "editor", from: P } as const;
		assert.deepEqual(inheritedChoice(row("Here", { inherited })), inherited);
		assert.equal(
			inheritedChoice(row("Above", { from: P, inherited })),
			null,
			"no Use inherited for a row from above",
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
	};
}

describe("the invite preview", () => {
	const KINDS = {
		"t.notes": kind("t.notes", { read: "viewer", write: "participant" }),
		"t.defaults": kind("t.defaults", { edit: "editor", read: "viewer" }),
		"t.vault": kind("t.vault", { manage: "admin" }),
	};
	const ROWS = [
		thing("Plan", "t.notes", null),
		thing("Rules", "t.defaults", null),
		thing("Pi rules", "t.defaults", P),
		thing("Hidden", "t.notes", P, true),
		thing("Keys", "t.vault", null),
		thing("Unknown", "t.gone", null),
	];
	const preview = (rung: Rung, target?: string) =>
		invitePreview(ROWS, KINDS, previewTables(), rung, target === undefined ? undefined : ids.thing(target)).map(
			({ row: each, ticks }) => `${each.name}: ${ticks.map((tick) => tick.name).join(", ")}`,
		);
	const CASES: readonly { readonly rung: Rung; readonly target?: string; readonly lines: readonly string[] }[] = [
		{ rung: "viewer", lines: ["Plan: read", "Rules: read", "Pi rules: read"] },
		{ rung: "editor", lines: ["Plan: read, write", "Rules: read, edit", "Pi rules: read"] },
		{ rung: "admin", lines: ["Plan: read, write", "Rules: read, edit", "Pi rules: read", "Keys: manage"] },
		{ rung: "editor", target: "Pi rules", lines: ["Pi rules: read, edit"] },
		{ rung: "viewer", target: "Keys", lines: [] },
	];
	for (const { rung, target, lines } of CASES)
		it(`${rung}${target === undefined ? " here" : ` on ${target}`}`, () => {
			assert.deepEqual(preview(rung, target), lines, "the preview's lines");
		});

	it("builds each kind's table once per kind's data", () => {
		const tables = previewTables();
		assert.equal(tables.of(KINDS["t.notes"]), tables.of(KINDS["t.notes"]));
	});
});
