// A kind's summary declaration (`summary.ts`, target §14): an object schema, a positive integer version, fields that are
// its numbers or texts, a `migrate` from version 2 on; a kind's next version keeps its summary or declares one of a
// higher version (a new shape at the same version, or a lower version, is refused).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { arr, bool, defineSummary, defineThing, int, obj, opt, str } from "@earendil-works/p4/v1";

const label = (key: string) => ({ namespace: "test", key, params: [] });
const V1 = defineSummary({ version: 1, schema: obj({ turns: int(), title: opt(str()) }), fields: ["turns", "title"] });
const Kind = defineThing("test.summed", { version: 1, ticks: { read: { label: label("read") } }, summary: V1 });

describe("declaring a summary", () => {
	it("takes an object schema and fields that are its numbers or texts", () => {
		assert.equal(V1.version, 1);
		assert.throws(() => defineSummary({ version: 1, schema: int() as never, fields: [] }), /is an object/);
		assert.throws(
			() => defineSummary({ version: 1, schema: obj({ done: bool() }), fields: ["done" as never] }),
			/no number or text/,
		);
		assert.throws(
			() => defineSummary({ version: 1, schema: obj({ tags: arr(str()) }), fields: ["tags" as never] }),
			/no number or text/,
		);
	});

	it("needs a positive integer version, and a migrate from version 2 on", () => {
		assert.throws(() => defineSummary({ version: 0, schema: obj({}), fields: [] }), /version is 1 or more/);
		assert.throws(() => defineSummary({ version: 1.5, schema: obj({}), fields: [] }), /version is 1 or more/);
		assert.throws(() => defineSummary({ version: 2, schema: obj({}), fields: [] }), /migrates the one before/);
	});
});

describe("a kind's next summary", () => {
	it("keeps it, or takes one of a higher version", () => {
		assert.equal(Kind.evolve((e) => e).info.summary, V1);
		const V2 = defineSummary({
			version: 2,
			schema: obj({ turns: int() }),
			fields: ["turns"],
			migrate: () => ({ turns: 0 }),
		});
		assert.equal(Kind.evolve((e) => e, { summary: V2 }).info.summary, V2);
	});

	it("refuses a new shape at the same version and a lower version", () => {
		const same = defineSummary({ version: 1, schema: obj({ turns: int() }), fields: [] });
		assert.throws(() => Kind.evolve((e) => e, { summary: same }), /needs a higher version/);
		const V3 = defineSummary({ version: 3, schema: obj({}), fields: [], migrate: () => ({}) });
		const next = Kind.evolve((e) => e, { summary: V3 });
		assert.throws(() => next.evolve((e) => e, { summary: V1 }), /version goes down/);
	});
});
