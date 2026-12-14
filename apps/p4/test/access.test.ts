// A held object's snapshots (`src/api/v1/web/access.ts`): `held.plain` and `held.can.<tick>` carry a contract's state,
// method and event members only, and their types promise no more: a local contract's keyed, `queries` and ordered
// members are its implementation's, never on a snapshot, so reading one is a type error (`@ts-expect-error`).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { event, keyed, method, obj, ordered, plugin, queries, str } from "@earendil-works/p4/v1";
import { accessOf, type PlainAccess } from "../src/api/v1/web/access.ts";

const Row = obj({ id: str() });

/** A local contract with a member of every sort. */
const Store = plugin("test").local("store", {
	version: 1,
	params: {},
	members: {
		name: str(),
		rename: method(obj({ name: str() })),
		renamed: event(str()),
		notes: keyed(str()),
		rows: queries(Row, { all: obj({}) }),
		order: ordered(Row, { key: ["id"], order: ["id"] }),
	},
});

describe("a local contract's plain snapshot", () => {
	it("carries its state, method and event members, and its type no others", () => {
		// The implementation's every member, as a reference of a local contract has them.
		const ref = { name: {}, rename: () => {}, renamed: {}, notes: {}, rows: {}, order: {} };
		const plain = accessOf(Store, ref, undefined).plain as PlainAccess<typeof Store>;
		assert.deepEqual(Object.keys(plain).sort(), ["name", "rename", "renamed"]);
		const typed: readonly (keyof PlainAccess<typeof Store>)[] = ["name", "rename", "renamed"];
		assert.deepEqual(typed, ["name", "rename", "renamed"]);
		// @ts-expect-error a keyed member is the implementation's, never on a snapshot
		assert.equal(plain.notes, undefined);
		// @ts-expect-error a `queries` member is the implementation's, never on a snapshot
		assert.equal(plain.rows, undefined);
		// @ts-expect-error an ordered member is the implementation's, never on a snapshot
		assert.equal(plain.order, undefined);
	});
});
