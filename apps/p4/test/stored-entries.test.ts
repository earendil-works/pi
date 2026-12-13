// Stored definitions as versions and fingerprints (`src/stored-entries.ts`): a version changed in place is a conflict
// naming the edit (a table's column added, dropped or retyped, a json column's schema at its version or its column
// made optional, its key, an index; a document's, thing value's or job's schema); a recorded version newer than the code's, and a table version
// gone from its history, are conflicts; a version recorded and no longer declared, an older document version and a
// name no longer declared are none; the versions a record lacks are listed; merging keeps every recorded entry; the
// file's text sorts names and versions (as numbers) and reads back, and a file of another shape is refused.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	conflictLine,
	conflicts,
	entriesText,
	merged,
	NO_ENTRIES,
	readEntries,
	type StoredEntries,
	sameEntries,
	type TableEntry,
	unrecorded,
} from "../src/stored-entries.ts";

/** A table version over `columns` (scalar names to types), keyed by `n`, fingerprinted `fingerprint`. */
function table(fingerprint: string, columns: TableEntry["columns"], indexes: TableEntry["indexes"] = {}): TableEntry {
	return { fingerprint, columns: { n: { type: "int" }, ...columns }, key: ["n"], indexes };
}

/** Entries with `tables`, and documents, values and jobs as given. */
function entries(parts: Partial<StoredEntries>): StoredEntries {
	return { ...NO_ENTRIES, ...parts };
}

const V1 = table("f1", {});

describe("conflicts", () => {
	it("names a table's column added in place, and how to change it instead", () => {
		const recorded = entries({ tables: { "acme.marks.rows": { 1: V1 } } });
		const declared = entries({ tables: { "acme.marks.rows": { 1: table("f2", { title: { type: "str" } }) } } });
		const found = conflicts(recorded, declared);
		assert.deepEqual(
			found,
			[{ kind: "edited", stored: "tables", name: "acme.marks.rows", version: 1, what: "column title added" }],
			"a column added in place is a conflict",
		);
		assert.equal(
			conflictLine(found[0]!),
			"acme.marks.rows (table) version 1 changed in place: column title added. Stores at version 1 refuse it: keep " +
				"version 1 as it shipped and make the change version 2, evolveTable(<the shipped version>, (t) => …) (data.md)",
		);
	});

	it("names a column dropped or retyped, a json column's schema changed at its version, the key and an index", () => {
		const before = {
			fingerprint: "f1",
			columns: {
				n: { type: "int" },
				gone: { type: "str" },
				count: { type: "int", default: 0 },
				order: { type: "json", version: 1, fingerprint: "j1" },
			},
			key: ["n"],
			indexes: { by_count: ["count", "n"] },
		} satisfies TableEntry;
		const after = {
			fingerprint: "f2",
			columns: {
				n: { type: "int" },
				count: { type: "int", optional: true },
				order: { type: "json", version: 1, fingerprint: "j2" },
			},
			key: ["n", "count"],
			indexes: { by_order: ["n"] },
		} satisfies TableEntry;
		const [found] = conflicts(
			entries({ tables: { "acme.marks.rows": { 1: before } } }),
			entries({ tables: { "acme.marks.rows": { 1: after } } }),
		);
		assert.equal(
			found?.kind === "edited" ? found.what : undefined,
			"column count changed from int = 0 to opt(int), column order changed its json schema at its version 1, " +
				"column gone dropped, key [n] became [n, count], index by_order added, index by_count dropped",
		);
	});

	it("names a json column made optional as that, not as its schema changed", () => {
		const json = { type: "json", version: 1, fingerprint: "j1" } as const;
		const [found] = conflicts(
			entries({ tables: { "acme.marks.rows": { 1: table("f1", { prefs: json }) } } }),
			entries({ tables: { "acme.marks.rows": { 1: table("f2", { prefs: { ...json, optional: true } }) } } }),
		);
		assert.equal(
			found?.kind === "edited" ? found.what : undefined,
			"column prefs changed from json v1 to opt(json v1)",
		);
	});

	it("names a document's, a thing value's and a persisted job's schema changed in place", () => {
		const recorded = entries({
			documents: { "acme.marks.prefs": { 1: "d1" } },
			values: { "acme.marks.count": { 1: "v1" } },
			jobs: { "acme.marks.sweep": { 1: "j1" } },
		});
		const declared = entries({
			documents: { "acme.marks.prefs": { 1: "d2" } },
			values: { "acme.marks.count": { 1: "v2" } },
			jobs: { "acme.marks.sweep": { 1: "j2" } },
		});
		assert.deepEqual(conflicts(recorded, declared).map(conflictLine), [
			"acme.marks.prefs (document) version 1 changed in place: its schema changed. Stores at version 1 refuse it: " +
				"keep version 1 as it shipped and make the change version 2, a higher version with migrate(old, from) (data.md)",
			"acme.marks.count (thing value) version 1 changed in place: its schema changed. Stores at version 1 refuse " +
				"it: keep version 1 as it shipped and make the change version 2, a higher version with migrate(old, from) " +
				"(data.md)",
			"acme.marks.sweep (persisted job) version 1 changed in place: its schema changed. Stores at version 1 refuse " +
				"it: keep version 1 as it shipped and make the change version 2, a higher version with accepts for the " +
				"runs stored at the older one (data.md)",
		]);
	});

	it("finds a recorded version newer than the code's, and a table version gone from its history", () => {
		const recorded = entries({
			tables: { "acme.marks.rows": { 1: V1, 2: table("f2", {}) } },
			documents: { "acme.marks.prefs": { 2: "d2" } },
		});
		const declared = entries({
			tables: { "acme.marks.rows": { 2: table("f2", {}), 3: table("f3", {}) } },
			documents: { "acme.marks.prefs": { 1: "d1" } },
		});
		assert.deepEqual(
			conflicts(recorded, declared),
			[
				{ kind: "dropped", name: "acme.marks.rows", version: 1 },
				{ kind: "newer", stored: "documents", name: "acme.marks.prefs", version: 2, declared: 1 },
			],
			"a dropped and a newer recorded version are conflicts",
		);
	});

	it("finds none for a proper bump, an older document version, or a name no longer declared", () => {
		const recorded = entries({
			tables: { "acme.marks.rows": { 1: V1 }, "acme.marks.gone": { 1: table("g1", {}) } },
			documents: { "acme.marks.prefs": { 1: "d1" } },
		});
		const declared = entries({
			tables: { "acme.marks.rows": { 1: V1, 2: table("f2", { title: { type: "str", default: "" } }) } },
			documents: { "acme.marks.prefs": { 2: "d2" } },
		});
		assert.deepEqual(conflicts(recorded, declared), []);
	});
});

describe("unrecorded and merged", () => {
	it("lists each declared version a record lacks, and merging adds them keeping every recorded entry", () => {
		const recorded = entries({ tables: { "acme.marks.rows": { 1: V1 } }, jobs: { "acme.marks.sweep": { 1: "j1" } } });
		const declared = entries({
			tables: { "acme.marks.rows": { 1: table("other", {}), 2: table("f2", {}) } },
			values: { "acme.marks.count": { 1: "v1" } },
		});
		assert.deepEqual(
			unrecorded(recorded, declared),
			[
				{ stored: "tables", name: "acme.marks.rows", version: 2 },
				{ stored: "values", name: "acme.marks.count", version: 1 },
			],
			"the versions the record lacks",
		);
		const next = merged(recorded, declared);
		assert.deepEqual(next, {
			tables: { "acme.marks.rows": { 1: V1, 2: table("f2", {}) } },
			documents: {},
			values: { "acme.marks.count": { 1: "v1" } },
			jobs: { "acme.marks.sweep": { 1: "j1" } },
		});
		assert.equal(sameEntries(next, recorded), false);
		assert.equal(sameEntries(merged(next, declared), next), true);
	});
});

describe("the file", () => {
	it("sorts names and versions (as numbers), one property a line, and reads back", () => {
		const stored = entries({
			tables: { "acme.marks.rows": { 10: table("f10", {}), 9: table("f9", {}, { by_n: ["n"] }) } },
			documents: { "b.doc": { 1: "d" }, "a.doc": { 2: "e" } },
		});
		const text = entriesText(stored);
		assert.ok(text.indexOf('"9"') < text.indexOf('"10"'), "version 9 before 10");
		assert.ok(text.indexOf('"a.doc"') < text.indexOf('"b.doc"'));
		assert.ok(text.includes('"by_n": ["n"]'), "a list of names on one line");
		assert.ok(text.endsWith("}\n"));
		assert.deepEqual(readEntries(text, "stored.json"), stored);
	});

	it("refuses a file of another shape, naming it", () => {
		assert.throws(
			() =>
				readEntries(
					JSON.stringify({ tables: { "acme.marks.rows": { 1: "f1" } }, documents: {}, values: {}, jobs: {} }),
					"x.json",
				),
			/x\.json: not a stored definitions file/,
		);
	});
});
