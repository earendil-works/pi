// A Selection's spec as its plugin writes it (`selection-spec.ts`, `summary.ts`): `defineSelection` with kinds as
// tokens and the helpers (`touchedWithin`, `attention`, `unread`, `marked`, `anyOf`, `allOf`) builds the spec data the
// hand-written specs had, field by field; a summary's field is named through its summary (`Summary.field`), an
// undeclared one refused in the types and at definition; `keep`, the `kept` condition and a screen's `since` are gone
// (type tests); a window's length is at least 1 ms; a bad name and a sort breaking the rule are refused at definition.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	bool,
	defineSummary,
	int,
	obj,
	opt,
	type ParamsOf,
	plugin,
	type Reference,
	type SelectionList,
	type SelectionSpec,
	str,
} from "@earendil-works/p4/v1";
import { allOf, anyOf, attention, marked, touchedWithin, unread } from "../../src/things/selection-spec.ts";
import { Device } from "./devices.ts";
import { TestSession } from "./kinds.ts";

const testNames = plugin("test");

const DAY = 24 * 60 * 60 * 1000;
const Pinned = testNames.mark("pinned", bool(), false);
const ReadAt = testNames.mark("read-at", int(), 0);
const Summary = defineSummary({
	version: 1,
	schema: obj({ answeredAt: opt(int()), title: opt(str()) }),
	fields: ["answeredAt", "title"],
});

describe("a Selection written with tokens and helpers", () => {
	it("builds the spec the hand-written data had, field by field", () => {
		const table: readonly [SelectionSpec, SelectionSpec][] = [
			[
				testNames.selection("sidebar", {
					kinds: [TestSession],
					depth: "here",
					where: anyOf(
						touchedWithin(7 * DAY),
						attention("working", "needs-you", "failed"),
						unread(ReadAt, Summary.field("answeredAt")),
						marked(Pinned, true),
					),
					sort: [{ by: "touchedAt", dir: "desc" }],
				}).spec,
				{
					rows: { kind: "kinds", kinds: [TestSession.name] },
					depth: "here",
					where: {
						op: "or",
						conditions: [
							{ op: "within", field: "touchedAt", ms: 7 * DAY },
							{ op: "attention", values: ["working", "needs-you", "failed"] },
							{ op: "before", mark: ReadAt.name, field: "summary.answeredAt" },
							{ op: "mine", mark: Pinned.name, value: true },
						],
					},
					sort: [{ by: "touchedAt", dir: "desc" }],
				},
			],
			[
				testNames.selection("devices", {
					kinds: { implementing: Device },
					depth: "everything",
					where: allOf(touchedWithin(DAY, "madeAt"), unread(ReadAt, "touchedAt")),
					sort: [{ by: "name", dir: "asc" }],
				}).spec,
				{
					rows: { kind: "interface", interface: Device.name },
					depth: "everything",
					where: {
						op: "and",
						conditions: [
							{ op: "within", field: "madeAt", ms: DAY },
							{ op: "before", mark: ReadAt.name, field: "touchedAt" },
						],
					},
					sort: [{ by: "name", dir: "asc" }],
				},
			],
			[
				testNames.selection("all", { kinds: "all", depth: "below", group: "kind", sort: [] }).spec,
				{ rows: { kind: "all" }, depth: "below", group: "kind", sort: [] },
			],
		];
		for (const [built, written] of table) assert.deepEqual(built, written);
	});

	it("names a summary's field through its summary: an undeclared one refused in the types and at definition", () => {
		assert.deepEqual(Summary.field("title"), { kind: "summary", field: "title" });
		// @ts-expect-error: the summary declares no field `nope`.
		assert.throws(() => Summary.field("nope"), /declares no field nope/);
	});

	it("has no `keep` and no `kept` condition", () => {
		// @ts-expect-error: a Selection keeps nothing by id; the page merges its open rows itself.
		const kept = () => testNames.selection("kept", { kinds: "all", depth: "here", where: { op: "kept" }, sort: [] });
		assert.throws(kept);
		// A screen's list has `more`, no `keep`; no `since`, as a member or a param: time windows age rows out in the
		// World (a type test: `true` would not type-check).
		const keep: "keep" extends keyof Reference<typeof SelectionList> ? true : false = false;
		const since: "since" extends keyof Reference<typeof SelectionList> ? true : false = false;
		const sinceParam: "since" extends keyof ParamsOf<typeof SelectionList> ? true : false = false;
		assert.deepEqual([keep, since, sinceParam], [false, false, false]);
	});

	it("refuses a sort breaking the rule and a window shorter than 1 ms", () => {
		assert.throws(
			() =>
				testNames.selection("sorts", {
					kinds: "all",
					depth: "here",
					sort: [
						{ by: "name", dir: "asc" },
						{ by: "touchedAt", dir: "desc" },
					],
				}),
			/at most two numbers, then at most one text/,
		);
		assert.throws(
			() => testNames.selection("never", { kinds: "all", depth: "here", where: touchedWithin(0), sort: [] }),
			/defineSelection: test\.never/,
		);
	});
});
