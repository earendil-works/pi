// A kind's summary declaration (`summary.ts`, target §14): an object schema (its fields typed by it), a positive
// integer version, a `migrate` from version 2 on; a kind's next version keeps its summary or declares one of a
// higher version (a new shape at the same version, or a lower version, is refused).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defineSummary, int, obj, opt, plugin, str } from "@earendil-works/pi-roam/v1";

const testNames = plugin("test");

const label = (key: string) => ({ namespace: "test", key, params: [] });
const V1 = defineSummary({ version: 1, schema: obj({ turns: int(), title: opt(str()) }), fields: ["turns", "title"] });
const Kind = testNames.thing("summed", { version: 1, ticks: { read: { label: label("read") } }, summary: V1 });

describe("declaring a summary", () => {
	it("takes an object schema", () => {
		assert.equal(V1.version, 1);
		assert.throws(() => defineSummary({ version: 1, schema: int(), fields: [] as never[] }), /is an object/);
	});

	it("needs a version that is a safe integer of 1 or more, and a migrate from version 2 on", () => {
		const version = /version is a safe integer of 1 or more/;
		assert.throws(() => defineSummary({ version: 0, schema: obj({}), fields: [] }), version);
		assert.throws(() => defineSummary({ version: 1.5, schema: obj({}), fields: [] }), version);
		const beyond = Number.MAX_SAFE_INTEGER + 1;
		assert.throws(
			() => defineSummary({ version: beyond, schema: obj({}), fields: [], migrate: () => ({}) }),
			version,
		);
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
