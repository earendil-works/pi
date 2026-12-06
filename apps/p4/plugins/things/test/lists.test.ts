// The lists' rows and orders (`lists.ts`): the things lists order nearest last (by `level`, then the key), every other
// whole list by its key alone (`id`: the page sorts by name); the archived fold by its folded name, the id breaking
// ties; the management row is a thing row with `onlyHere`, and a thing row refuses it (rows are closed objects); a
// child row's presence is tagged, an inert one with no facts; the people rows' contracts change their declaration only
// with their version.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	ArchivedRowOrder,
	ChildRow,
	ChildRowOrder,
	Locate,
	ManagedRow,
	PartyRowOrder,
	PeopleList,
	PickerRowOrder,
	type ThingListRow,
	ThingListRow as ThingListRowSchema,
	ThingRowOrder,
	Workspace,
} from "@earendil-works/p4/v1";
import { checkValue } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../contract.server.ts";
import { partyKey } from "../contract.ts";

/** A person's party key, from their id's text. */
const personKey = (id: string) => partyKey({ kind: "person", person: ids.person(id) });

const row = (id: string, name: string, hidden = false, level = 0): ThingListRow => ({
	thing: ids.thing(id),
	kind: ids.kind("@earendil-works/p4-notes.notes"),
	implements: ids.kind(""),
	name,
	view: null,
	from: null,
	level,
	hidden,
	available: true,
	letIn: true,
	fixed: false,
});

describe("the lists' orders", () => {
	it("thing rows order nearest last (by level, then key); party, picker and child rows by their key alone", () => {
		const things = [
			row("c", "a", true, 2),
			row("b", "zebra"),
			row("a2", "apple", false, 2),
			row("a1", "apple", false, 1),
		];
		assert.deepEqual(
			things.sort((a, b) => ThingRowOrder.compare(a, b)).map(({ thing }) => thing),
			["b", "a1", "a2", "c"],
		);
		const party = (id: string, name: string) => ({
			partyKey: personKey(id),
			party: { kind: "everyone" } as const,
			name,
			unnamed: false,
			from: null,
			hidden: false,
			owner: false,
			guests: false,
		});
		assert.deepEqual(
			[party("p2", "a"), party("p1", "b")]
				.sort((a, b) => PartyRowOrder.compare(a, b))
				.map(({ partyKey }) => partyKey),
			[personKey("p1"), personKey("p2")],
		);
		const pick = (id: string, name: string) => ({
			partyKey: personKey(id),
			party: { kind: "everyone" } as const,
			name,
			unnamed: false,
			rank: 0,
		});
		assert.deepEqual(
			[pick("z", "a"), pick("a", "z")].sort((a, b) => PickerRowOrder.compare(a, b)).map(({ partyKey }) => partyKey),
			[personKey("a"), personKey("z")],
		);
		const child = (id: string, name: string): ChildRow => ({
			workspace: ids.workspace(id),
			kind: ids.kind("@earendil-works/p4-things.plain"),
			name,
			presence: { kind: "inert" },
		});
		assert.deepEqual(
			[child("w2", "a"), child("w0", "b")]
				.sort((a, b) => ChildRowOrder.compare(a, b))
				.map(({ workspace }) => workspace),
			["w0", "w2"],
		);
	});

	it("the archived fold pages by its folded name, the id breaking ties", () => {
		const archived = (id: string, sort: string) => ({
			workspace: ids.workspace(id),
			kind: ids.kind("@earendil-works/p4-things.plain"),
			name: sort,
			sort,
		});
		const rows = [archived("w2", "a"), archived("w1", "a"), archived("w0", "b")];
		assert.deepEqual(
			rows.sort((a, b) => ArchivedRowOrder.compare(a, b)).map(({ workspace }) => workspace),
			["w1", "w2", "w0"],
		);
	});
});

describe("the rows", () => {
	it("a management row is a thing row with `onlyHere`; a thing row has none", () => {
		const managed = { ...row("a", "a"), onlyHere: true };
		assert.equal(checkValue(ManagedRow, managed), undefined);
		assert.notEqual(checkValue(ThingListRowSchema, managed), undefined);
	});

	it("a child row is present with its facts and marks, or inert with none", () => {
		const present = {
			workspace: ids.workspace("w"),
			kind: ids.kind("@earendil-works/p4-things.plain"),
			name: "W",
			presence: { kind: "present", touchedAt: ids.epochMs(1), attention: "none", summary: null, marks: {} },
		};
		assert.equal(checkValue(ChildRow, present), undefined);
		assert.equal(
			checkValue(ChildRow, {
				workspace: ids.workspace("w"),
				kind: ids.kind("@earendil-works/p4-things.plain"),
				name: "W",
				presence: { kind: "inert" },
			}),
			undefined,
		);
		const leaked = {
			workspace: ids.workspace("w"),
			kind: ids.kind("@earendil-works/p4-things.plain"),
			name: "W",
			presence: { kind: "inert", touchedAt: ids.epochMs(1) },
		};
		assert.notEqual(checkValue(ChildRow, leaked), undefined);
	});
});

// Astra, ERNDL-1524 round 1: `PartyRow.owner` changed six declarations at unchanged versions. The lists the page holds
// moved to version 2; a move's report keeps its row without `owner`, so `Workspace` (whose version reads stored tick
// rows) and the store's contract did not change. ERNDL-1502: `PartyRow.guests` moved the lists to 3 (the report's row
// still without it); `putGuestsBack` moved `Workspace` to 2 (an `evolve` of 1: stored tick rows keep reading) and the
// store to 5 (with a refusal's reason). ERNDL-1537: the typed ids' renames (a row's `partyKey`, `workspace`, `thing`;
// `callerKey`, `screen`, `kind` params) changed all four in place, at their versions: no compatibility is kept before
// the release, and every built-in restarts with them.
describe("the people rows' contracts", () => {
	it("change their declaration only with their version", () => {
		const pinned = [PeopleList, Locate, Workspace, ThingsStore].map(({ name, version, fingerprint }) => [
			name,
			version,
			fingerprint,
		]);
		assert.deepEqual(pinned, [
			["@earendil-works/p4-things.people-list", 3, "6f2ff6885feefb39"],
			["@earendil-works/p4-things.locate", 3, "f8f26dbe05cae02d"],
			["@earendil-works/p4-things.workspace", 2, "c9a98759fa90732c"],
			["@earendil-works/p4-things.store", 5, "cfd4526c0eff6efb"],
		]);
	});
});
