// The lists' rows and orders (`lists.ts`): the things lists order nearest last (by `level`, then the key), every other
// whole list by its key alone (`id`: the page sorts by name); the archived fold by its folded name, the id breaking
// ties; the management row is a thing row with `onlyHere`, and a thing row refuses it (rows are closed objects); a
// child row's presence is tagged, an inert one with no facts.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	ArchivedRowOrder,
	ChildRow,
	ChildRowOrder,
	ManagedRow,
	PartyRowOrder,
	PickerRowOrder,
	type ThingListRow,
	ThingListRow as ThingListRowSchema,
	ThingRowOrder,
} from "@earendil-works/p4/v1";
import { checkValue } from "@earendil-works/p4/v1/server";

const row = (id: string, name: string, hidden = false, level = 0): ThingListRow => ({
	id,
	kind: "notes.notes",
	implements: "",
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
			things.sort((a, b) => ThingRowOrder.compare(a, b)).map(({ id }) => id),
			["b", "a1", "a2", "c"],
		);
		const party = (id: string, name: string) => ({
			id,
			party: { kind: "everyone" } as const,
			name,
			unnamed: false,
			from: null,
			hidden: false,
			owner: false,
		});
		assert.deepEqual(
			[party("p2", "a"), party("p1", "b")].sort((a, b) => PartyRowOrder.compare(a, b)).map(({ id }) => id),
			["p1", "p2"],
		);
		const pick = (id: string, name: string) => ({
			id,
			party: { kind: "everyone" } as const,
			name,
			unnamed: false,
			rank: 0,
		});
		assert.deepEqual(
			[pick("z", "a"), pick("a", "z")].sort((a, b) => PickerRowOrder.compare(a, b)).map(({ id }) => id),
			["a", "z"],
		);
		const child = (id: string, name: string): ChildRow => ({
			id,
			kind: "things.plain",
			name,
			presence: { kind: "inert" },
		});
		assert.deepEqual(
			[child("w2", "a"), child("w0", "b")].sort((a, b) => ChildRowOrder.compare(a, b)).map(({ id }) => id),
			["w0", "w2"],
		);
	});

	it("the archived fold pages by its folded name, the id breaking ties", () => {
		const archived = (id: string, sort: string) => ({ id, kind: "things.plain", name: sort, sort });
		const rows = [archived("w2", "a"), archived("w1", "a"), archived("w0", "b")];
		assert.deepEqual(
			rows.sort((a, b) => ArchivedRowOrder.compare(a, b)).map(({ id }) => id),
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
			id: "w",
			kind: "things.plain",
			name: "W",
			presence: { kind: "present", touchedAt: 1, attention: "none", summary: null, marks: {} },
		};
		assert.equal(checkValue(ChildRow, present), undefined);
		assert.equal(
			checkValue(ChildRow, { id: "w", kind: "things.plain", name: "W", presence: { kind: "inert" } }),
			undefined,
		);
		const leaked = { id: "w", kind: "things.plain", name: "W", presence: { kind: "inert", touchedAt: 1 } };
		assert.notEqual(checkValue(ChildRow, leaked), undefined);
	});
});
