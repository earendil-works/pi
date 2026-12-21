// A held object's snapshots (`src/api/v1/web/access.ts`): `held.plain` and `held.can.<tick>` carry a contract's state,
// method and event members only, and their types promise no more: a local contract's keyed, `queries`, ordered and
// cached members are its implementation's, never on a snapshot, so reading one is a type error (`@ts-expect-error`);
// `held.can` names the granted ticks only, a tick named as an `Object.prototype` member too.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	byEq,
	cached,
	cachedFacts,
	event,
	keyed,
	method,
	obj,
	ordered,
	plugin,
	queries,
	Server,
	str,
} from "@earendil-works/pi-roam/v1";
import { accessOf, type PlainAccess } from "../src/api/v1/web/access.ts";

const Row = obj({ id: str() });

const Facts = cachedFacts({ rows: { row: Row, key: ["id"], indexes: { byId: byEq("id") } } } as const);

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
		facts: cached(Facts),
	},
});

describe("a local contract's plain snapshot", () => {
	it("carries its state, method and event members, and its type no others", () => {
		// The implementation's every member, as a reference of a local contract has them.
		const ref = { name: {}, rename: () => {}, renamed: {}, notes: {}, rows: {}, order: {}, facts: {} };
		const plain = accessOf(Store, ref, undefined).plain as PlainAccess<typeof Store>;
		assert.deepEqual(Object.keys(plain).sort(), ["name", "rename", "renamed"]);
		// The members it carries are typed.
		plain satisfies Record<"name" | "rename" | "renamed", unknown>;
		// @ts-expect-error a keyed member is the implementation's, never on a snapshot
		assert.equal(plain.notes, undefined);
		// @ts-expect-error a `queries` member is the implementation's, never on a snapshot
		assert.equal(plain.rows, undefined);
		// @ts-expect-error an ordered member is the implementation's, never on a snapshot
		assert.equal(plain.order, undefined);
		// @ts-expect-error a cached member is the implementation's, never on a snapshot
		assert.equal(plain.facts, undefined);
	});
});

/** A remote contract with ticks named as `Object.prototype`'s members. */
const Odd = plugin("test").remote("odd", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	methods: { look: method(), say: method() },
	ticks: { toString: { gives: ["look"] }, constructor: { gives: ["say"] } },
});

// Page audit round 2 (base-web P1): `can` was a plain object, so a tick not granted named as one of its prototype's
// members read that member (a function), as if granted.
describe("a reference's tick snapshots", () => {
	it("name only the granted ticks, a tick named as an Object.prototype member too", () => {
		const ref = { look: () => {}, say: () => {} };
		type Can = { readonly toString?: { readonly look?: unknown }; readonly constructor?: unknown };
		const none = accessOf(Odd, ref, new Set()).can as Can;
		assert.equal(none.toString, undefined, "toString not granted");
		assert.equal(none.constructor, undefined, "constructor not granted");
		const granted = accessOf(Odd, ref, new Set(["toString"])).can as Can;
		assert.equal(granted.toString?.look, ref.look, "toString granted: its own snapshot");
		assert.equal(granted.constructor, undefined, "constructor still not granted");
	});
});
