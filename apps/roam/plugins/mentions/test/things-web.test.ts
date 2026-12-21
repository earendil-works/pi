// Thing kinds' sources on the page (`things-web.ts`, ERNDL-1496 review round 1, Astra's should 5): the things list is
// split by kind once per list value, shared by every kind's source, so a keystroke walks only the kind's own things;
// only things the person is let in on, that have a name and that show here are offered (a Hide holder's row of a thing
// hidden here is not); the split goes with its list (a `WeakMap`).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ThingListRow } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { collected } from "../../../test/until.ts";
import { rowsOfKind } from "../things-web.ts";

/** A row of `kind` named `name`. */
const row = (thing: string, kind: string, name: string, letIn = true, hidden = false): ThingListRow => ({
	thing: ids.thing(thing),
	kind: ids.kind(kind),
	implements: ids.kind(""),
	name,
	view: null,
	from: null,
	level: 0,
	hidden,
	available: true,
	letIn,
	fixed: false,
	kept: null,
	blocked: null,
	shares: false,
	ticks: [],
	places: true,
});

describe("the things list by kind", () => {
	it("is split once per list value and shared by the kinds; only named things the person is let in on", () => {
		const rows = [
			row("n1", "document", "Plan"),
			row("t1", "tally", "Votes"),
			row("n2", "document", ""),
			row("n3", "document", "Hidden", false),
		];
		const documents = rowsOfKind(rows, "document");
		assert.deepEqual(
			documents.map(({ thing }) => thing),
			["n1"],
		);
		assert.equal(rowsOfKind(rows, "document"), documents, "the same split for the same list: no walk per keystroke");
		assert.deepEqual(
			rowsOfKind(rows, "tally").map(({ thing }) => thing),
			["t1"],
		);
		assert.deepEqual(rowsOfKind(rows, "other"), []);
		assert.notEqual(rowsOfKind([...rows], "document"), documents, "a new list value is split again");
	});

	it("leaves out a thing hidden here: a Hide holder's row of it is only how it would show", () => {
		const rows = [row("n1", "document", "Plan"), row("n4", "document", "From above", true, true)];
		assert.deepEqual(
			rowsOfKind(rows, "document").map(({ thing }) => thing),
			["n1"],
			"a thing hidden here is not offered",
		);
	});

	it("goes with its list", async () => {
		let rows: ThingListRow[] | undefined = [row("n1", "document", "Plan")];
		const split = new WeakRef(rowsOfKind(rows, "document"));
		rows = undefined;
		assert.ok(await collected([split]));
	});
});
