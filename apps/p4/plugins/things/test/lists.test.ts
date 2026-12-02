// The lists' rows and orders (`lists.ts`): a thing row's order puts hidden rows last, then sorts by the folded name,
// the id breaking ties; a party row's likewise by its key; a child row by its folded name, then its id; the
// management row is a thing row with `onlyHere`, and a thing row refuses it (rows are closed objects).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	ChildRowOrder,
	ManagedRow,
	PartyRowOrder,
	PickerRowOrder,
	type ThingListRow,
	ThingListRow as ThingListRowSchema,
	ThingRowOrder,
} from "@earendil-works/p4/v1";
import { checkValue } from "@earendil-works/p4/v1/server";

const row = (thing: string, sort: string, hidden = false): ThingListRow => ({
	thing,
	kind: "notes.notes",
	implements: "",
	name: sort,
	sort,
	view: null,
	from: { kind: "here" },
	hidden,
	available: true,
	letIn: true,
	fixed: false,
});

describe("the lists' orders", () => {
	it("thing rows: hidden last, then the folded name, the id breaking ties", () => {
		const rows = [row("c", "b", true), row("b", "zebra"), row("a2", "apple"), row("a1", "apple")];
		const ids = [...rows].sort((a, b) => ThingRowOrder.compare(a, b)).map(({ thing }) => thing);
		assert.deepEqual(ids, ["a1", "a2", "b", "c"]);
	});

	it("party rows by hidden, sort, key; child rows by sort, then id", () => {
		const party = (key: string, sort: string, hidden = false) => ({
			party: { kind: "everyone" } as const,
			key,
			label: sort,
			unnamed: false,
			sort,
			from: { kind: "here" } as const,
			hidden,
		});
		const parties = [party("p3", "a", true), party("p2", "b"), party("p1", "b")];
		assert.deepEqual(
			parties.sort((a, b) => PartyRowOrder.compare(a, b)).map(({ key }) => key),
			["p1", "p2", "p3"],
		);
		const child = (workspace: string, sort: string) => ({
			workspace,
			kind: "things.plain",
			name: sort,
			sort,
			archived: { kind: "no" } as const,
		});
		const children = [child("w2", "a"), child("w1", "a"), child("w0", "b")];
		assert.deepEqual(
			children.sort((a, b) => ChildRowOrder.compare(a, b)).map(({ workspace }) => workspace),
			["w1", "w2", "w0"],
		);
	});

	it("an agent the caller may not name (unnamed) comes after the named parties, hidden ones still last", () => {
		const row = (key: string, sort: string, unnamed: boolean, hidden = false) => ({
			party: { kind: "agent", session: key } as const,
			key,
			label: unnamed ? "" : sort,
			unnamed,
			sort: unnamed ? "" : sort,
			from: { kind: "here" } as const,
			hidden,
		});
		const parties = [row("u", "", true), row("z", "zed", false), row("h", "", true, true), row("a", "ann", false)];
		assert.deepEqual(
			parties.sort((a, b) => PartyRowOrder.compare(a, b)).map(({ key }) => key),
			["a", "z", "u", "h"],
		);
		const picks = [row("u", "", true), row("z", "zed", false)].map(({ party, key, label, unnamed, sort }) => ({
			party,
			key,
			label,
			unnamed,
			sort,
			rank: 0,
		}));
		assert.deepEqual(
			picks.sort((a, b) => PickerRowOrder.compare(a, b)).map(({ key }) => key),
			["z", "u"],
		);
		// The agents newest first: `rank` (the activity negated) before the rest.
		const recent = [
			{ ...picks[0]!, key: "old", rank: -10 },
			{ ...picks[1]!, key: "new", rank: -20 },
		];
		assert.deepEqual(
			recent.sort((a, b) => PickerRowOrder.compare(a, b)).map(({ key }) => key),
			["new", "old"],
		);
	});

	it("a management row is a thing row with `onlyHere`; a thing row has none", () => {
		const managed = { ...row("a", "a"), onlyHere: true };
		assert.equal(checkValue(ManagedRow, managed), undefined);
		assert.notEqual(checkValue(ThingListRowSchema, managed), undefined);
	});
});
