// A kind as device policy reads it (`kind-facts.ts`): its facts from its data and policy hooks (restrictable for
// `make` or for what its things run, its interface, seeded, F2's settable fields' file schemas and withheld ticks),
// and the declaration policy thrown at registration: a seeded kind can't be restricted.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { bool, type KindInfo, type KindName, str } from "@earendil-works/p4/v1";
import { kindFactsOf, workspaceFactsOf } from "../../src/things/kind-facts.ts";
import { Board } from "./kinds.ts";

/** The board's data, with or without a seed. */
const info = (seeded: boolean): KindInfo => ({
	...Board.info,
	seed: seeded ? { name: "board", input: {} } : undefined,
});

describe("a kind's facts", () => {
	it("say what policy may restrict: nothing, its make, or what its things run", () => {
		assert.equal(kindFactsOf(info(false), undefined).restrict, "none");
		assert.equal(kindFactsOf(info(false), { restrict: {} }).restrict, "make");
		assert.equal(kindFactsOf(info(false), { restrict: { runs: {} } }).restrict, "runs");
		assert.equal(kindFactsOf(info(false), undefined).implements, "");
	});

	it("take a field's file schema over its stored one, and the lock's withheld ticks", () => {
		const fields = { on: bool(), name: str() };
		const file = { on: str() };
		const facts = kindFactsOf(info(true), { value: { fields, file }, lock: { withholds: ["write"] } });
		assert.equal(facts.seeded, true);
		assert.equal(facts.values?.on, file.on);
		assert.equal(facts.values?.name, fields.name);
		assert.deepEqual(facts.withholds, ["write"]);
	});

	it("refuse a seeded kind that declares a restriction, at registration", () => {
		assert.throws(() => kindFactsOf(info(true), { restrict: {} }), /a seeded kind can't be restricted/);
	});

	it("of a workspace kind restrict nothing", () => {
		assert.deepEqual(workspaceFactsOf("pi.test.space" as KindName), {
			kind: "pi.test.space",
			level: "workspace",
			implements: "",
			restrict: "none",
			seeded: false,
			values: undefined,
			withholds: undefined,
		});
	});
});
