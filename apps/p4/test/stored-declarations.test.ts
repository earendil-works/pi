// What code declares as stored data (`src/stored-declarations.ts`): every version of a table's history with Chord's
// column records (a json column's version and fingerprint among them), a persisted document but not one in memory, a
// thing value's document, a persisted job but not one in memory; one version made twice with different definitions
// refused, and a table version whose history differs from its newest definition's (also a tie at the newest version,
// in either order), a repeated identical one read once. A facet script evaluated with its host's modules and the
// recording `/v1`: what its top level makes, exported or not, evolved or not (`evolveTable`'s options passed on), in a
// worker script with `/v1/worker`'s own values; a definition made in the facet's function unseen; a script throwing at
// its top answered as failed with its error; the declarations kept per build and let go with it.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, evolveTable, int, json, obj, plugin, str } from "@earendil-works/p4/v1";
import { declaredBy, entriesOf, type StoredDefinitions } from "../src/stored-declarations.ts";
import { type BuiltStoring, builtIn, pluginRoot } from "./stored-plugins.ts";
import { collected } from "./until.ts";

const acme = plugin("acme.marks");

/** `parts` as definitions, the rest none. */
function definitions(parts: Partial<StoredDefinitions>): StoredDefinitions {
	return { tables: [], documents: [], values: [], jobs: [], ...parts };
}

describe("entriesOf", () => {
	it("reads every version of a table's history, a json column's version and fingerprint in its record", () => {
		const RowsV1 = acme.table("rows", {
			version: 1,
			columns: { n: int(), order: json(str(), { version: 1 }) },
			key: ["n"],
			indexes: { by_order: ["n"] },
		});
		const Rows = evolveTable(RowsV1, (t) => t.add("title", str({ default: "" })));
		const { tables } = entriesOf(definitions({ tables: [Rows] }));
		assert.deepEqual(Object.keys(tables["acme.marks.rows"]!), ["1", "2"]);
		const first = tables["acme.marks.rows"]![1]!;
		assert.equal(first.fingerprint, RowsV1.fingerprint);
		assert.equal(first.columns.order?.type, "json");
		assert.equal(first.columns.order?.version, 1);
		assert.equal(typeof first.columns.order?.fingerprint, "string");
		assert.deepEqual(first.key, ["n"]);
		assert.deepEqual(first.indexes, { by_order: ["n"] });
		assert.equal(tables["acme.marks.rows"]![2]!.fingerprint, Rows.fingerprint);
	});

	it("reads a persisted document and a persisted job, not a document or a job in memory", () => {
		const Prefs = acme.document("prefs", {
			schema: obj({ n: int() }),
			version: 2,
			persist: true,
			initial: () => ({ n: 0 }),
			checkpointWhen: () => true,
		});
		const Memory = acme.document("memory", { schema: obj({ n: int() }), version: 1, initial: () => ({ n: 0 }) });
		const Sweep = acme.job("sweep", { version: 1, args: obj({}), result: obj({}), persist: { resume: "rerun" } });
		const Quick = acme.job("quick", { version: 1, args: obj({}), result: obj({}) });
		const entries = entriesOf(definitions({ documents: [Prefs, Memory], jobs: [Sweep, Quick] }));
		assert.deepEqual(entries.documents, { "acme.marks.prefs": { 2: Prefs.fingerprint } });
		assert.deepEqual(entries.jobs, { "acme.marks.sweep": { 1: Sweep.fingerprint } });
	});

	it("refuses a table version declared apart from its newest definition's history", () => {
		const RowsV1 = acme.table("rows", { version: 1, columns: { n: int() }, key: ["n"] });
		const RowsV2 = acme.table("rows", { version: 2, columns: { n: int(), m: int() }, key: ["n"] });
		assert.throws(
			() => entriesOf(definitions({ tables: [RowsV1, RowsV2] })),
			/table acme\.marks\.rows version 1 is declared apart from the history of its version 2/,
			"a disconnected history is refused",
		);
		const evolved = evolveTable(RowsV1, (t) => t.add("m", int({ default: 0 })));
		const again = acme.table("rows", { version: 1, columns: { n: int() }, key: ["n"] });
		const { tables } = entriesOf(definitions({ tables: [RowsV1, evolved, again] }));
		assert.deepEqual(Object.keys(tables["acme.marks.rows"]!), ["1", "2"], "one history, its versions once");
	});

	it("refuses a tie at the newest version whose histories differ, in either order", () => {
		const RowsV1 = acme.table("rows", { version: 1, columns: { n: int() }, key: ["n"] });
		const Evolved = evolveTable(RowsV1, (t) => t.add("m", int({ default: 0 })));
		const Bare = acme.table("rows", { version: 2, columns: { n: int(), m: int({ default: 0 }) }, key: ["n"] });
		assert.equal(Bare.fingerprint, Evolved.fingerprint, "the same columns at version 2");
		for (const tables of [
			[RowsV1, Evolved, Bare],
			[RowsV1, Bare, Evolved],
		])
			assert.throws(
				() => entriesOf(definitions({ tables })),
				/is declared apart from the history of its version 2/,
				"a tie with another history is refused",
			);
	});

	it("refuses one version made twice with different definitions", () => {
		const a = acme.table("rows", { version: 1, columns: { n: int() }, key: ["n"] });
		const b = acme.table("rows", { version: 1, columns: { n: int(), m: int() }, key: ["n"] });
		assert.throws(
			() => entriesOf(definitions({ tables: [a, b] })),
			/table acme\.marks\.rows version 1 is declared twice, with different definitions/,
		);
	});
});

/** A plugin `marks` of the root `files` make (`marks/<file>`), its one script built. */
async function built(files: Readonly<Record<string, string>>): Promise<BuiltStoring> {
	const root = await pluginRoot(
		Object.fromEntries(Object.entries(files).map(([file, text]) => [`marks/${file}`, text])),
	);
	closes.push(root.close);
	const [one] = await builtIn(root.root, context);
	return one!;
}

/** What `files`' one script declares. */
async function declaredIn(files: Readonly<Record<string, string>>) {
	const { plugin, script, kind } = await built(files);
	return declaredBy(plugin, script, kind);
}

/** The entries of a declaration that evaluated; one that failed throws its error. */
function entriesOfDeclared(declared: ReturnType<typeof declaredBy>) {
	if (declared.kind === "failed") throw declared.error;
	return declared.entries;
}

const closes: (() => Promise<void>)[] = [];

afterEach(async () => {
	for (const close of closes.splice(0)) await close();
});

/** A facet making what `body` declares at its top level, importing `/v1`'s `names` (and `more` lines). */
const FACET = (
	body: string,
	more = "",
) => `import { defineFacet, editor, evolveTable, int, lit, method, obj, plugin, str, viewer } from "@earendil-works/p4/v1";
${more}
const marks = plugin("acme.marks");
${body}
export default defineFacet(() => {});
`;

describe("declaredBy", () => {
	it("records what a script's top level makes: exported or not, evolved, a thing value; not what its facet makes", async () => {
		const entries = entriesOfDeclared(
			await declaredIn({
				"server.ts": `import { defineFacet, editor, evolveTable, int, method, obj, plugin, str, viewer } from "@earendil-works/p4/v1";
const marks = plugin("acme.marks");
const messages = marks.messages({ en: { read: "Read" } });
const RowsV1 = marks.table("rows", { version: 1, columns: { n: int() }, key: ["n"] });
export const Rows = evolveTable(RowsV1, (t) => t.add("title", str({ default: "" })));
const Counter = marks.thing("counter", { version: 1, make: { atLeast: editor }, state: { count: int() }, methods: { add: method() }, ticks: { read: { label: messages.message("read"), gives: ["count", "add"], atLeast: viewer } } });
const Count = marks.thingValue(Counter, "count", { version: 1, schema: int(), empty: 0 });
export default defineFacet(() => {
	marks.table("later", { version: 1, columns: { n: int() }, key: ["n"] });
});
`,
			}),
		);
		assert.deepEqual(Object.keys(entries.tables), ["acme.marks.rows"]);
		assert.deepEqual(Object.keys(entries.tables["acme.marks.rows"]!), ["1", "2"]);
		assert.deepEqual(Object.keys(entries.values), ["acme.marks.count"]);
	});

	it("passes evolveTable's options on: a column the old version exposes can be dropped with exposes none", async () => {
		const entries = entriesOfDeclared(
			await declaredIn({
				"server.ts":
					FACET(`const Public = marks.columns("public", { columns: { n: int(), title: str() }, key: ["n"] });
const RowsV1 = marks.table("rows", { version: 1, columns: Public.columns, key: ["n"], exposes: Public });
const Rows = evolveTable(RowsV1, (t) => t.drop("title"), { exposes: "none" });`),
			}),
		);
		assert.deepEqual(Object.keys(entries.tables["acme.marks.rows"]!), ["1", "2"], "the drop declared");
	});

	it("evaluates a worker script with the worker's own modules: a name and a schema from /v1/worker's values", async () => {
		const entries = entriesOfDeclared(
			await declaredIn({
				"worker.ts": FACET(
					// biome-ignore lint/suspicious/noTemplateCurlyInString: the plugin's source, as text
					'const Rows = marks.table(`${CODEMODE_TOOL_NAME.replaceAll("_", "-")}-rows`, { version: 1, columns: { n: int() }, key: ["n"] });\nconst Prefs = marks.document("prefs", { schema: obj({ tool: lit(CODEMODE_TOOL_NAME) }), version: 1, persist: true, initial: () => ({ tool: CODEMODE_TOOL_NAME }), checkpointWhen: () => true });',
					'import { CODEMODE_TOOL_NAME } from "@earendil-works/p4/v1/worker";',
				),
			}),
		);
		assert.deepEqual(Object.keys(entries.tables), ["acme.marks.codemode-rows"]);
		assert.deepEqual(Object.keys(entries.documents), ["acme.marks.prefs"]);
	});

	it("answers a script that throws at its top as failed, with its error", async () => {
		const declared = await declaredIn({ "server.ts": `throw new Error("marks: broken");\n${FACET("")}` });
		assert.equal(declared.kind, "failed");
		if (declared.kind === "failed") assert.match(String(declared.error), /marks: broken/);
	});

	it("reads a build once and lets its declarations go with it", async () => {
		const files = {
			"server.ts": FACET(`const Rows = marks.table("rows", { version: 1, columns: { n: int() }, key: ["n"] });`),
		};
		const ref = await (async () => {
			const { plugin, script, kind } = await built(files);
			const first = declaredBy(plugin, script, kind);
			assert.equal(declaredBy(plugin, script, kind), first, "the kept declarations");
			return new WeakRef(script);
		})();
		assert.equal(await collected([ref]), true);
	});
});
