// Table handles (slice 6a §7): reads outside a transaction, and cells the code cannot read.

import { afterEach, describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { bool, int, obj, opt, str } from "../../src/contracts/index.ts";
import { and, eq, gte, inArray, isNull, prefix } from "../../src/store/expression.ts";
import { json } from "../../src/store/json-column.ts";
import { query } from "../../src/store/query.ts";
import type { StagedWrite } from "../../src/store/step.ts";
import type { ChordStore } from "../../src/store/store.ts";
import { defineTable } from "../../src/store/table.ts";
import { TableChanges } from "../../src/store/table-changes.ts";
import { evolveTable } from "../../src/store/table-evolve.ts";
import { rowsPage, type TableHandle } from "../../src/store/table-handle.ts";
import { COUNTS_COMPILES } from "../sqlite/helpers.ts";
import {
	compileCountingStore,
	holdNextCommit,
	listCountingStore,
	memoryStore,
	rejection,
	tableIn,
	tableOwner,
	visitCountingStore,
} from "../support.ts";

const Edits = defineTable("edits", {
	version: 1,
	columns: {
		id: str(),
		path: str(),
		at: int(),
		done: bool({ default: false }),
		note: opt(str()),
		meta: json(obj({ a: int() }), { version: 1 }),
	},
	key: ["id"],
	indexes: { by_path: ["path", "at"] },
});

let store: ChordStore;
afterEach(async () => {
	await store?.close(context);
});

/** A table with `count` rows e0..e(count-1): path `p/<i % 3>`, at `i`; on `on`, or a new store. */
async function filled(count: number, owner = tableOwner(), on?: ChordStore): Promise<TableHandle> {
	store = on ?? (await memoryStore());
	const edits = await tableIn(store, Edits, owner);
	const staged: StagedWrite[] = [];
	const changes = new TableChanges(edits, staged);
	for (let i = 0; i < count; i++)
		changes.put({ id: `e${String(i).padStart(3, "0")}`, path: `p/${i % 3}`, at: i, meta: { a: i } });
	await store.commit(staged, { admit: () => true, adopt: () => {} }, context);
	return edits;
}

describe("reads outside a transaction", () => {
	it("get takes a key object and reads committed rows as stored", async () => {
		const edits = await filled(3);
		expect(await edits.get({ id: "e001" }, context)).toEqual({
			id: "e001",
			path: "p/1",
			at: 1,
			done: false,
			meta: { a: 1 },
		});
		expect(await edits.get({ id: "nope" }, context)).toBeUndefined();
		expect(await rejection(edits.get({ id: "e001", path: "x" }, context))).toMatchObject({
			code: "invalid",
			reason: "args",
		});
	});

	it("page fetches limit + 1 for next, and the cursor continues in order with the key tie-break", async () => {
		const edits = await filled(10);
		const q = query(Edits)
			.where((e) => prefix(e.path, "p/"))
			.orderBy((e) => e.path, "desc");
		const seen: string[] = [];
		let after: string | undefined;
		do {
			const page = await edits.page(q, 3, context, after === undefined ? {} : { after });
			expect(page.items.length).toBeLessThanOrEqual(3);
			seen.push(...page.items.map((row) => `${row.path}:${row.id}`));
			after = page.next;
		} while (after !== undefined);
		const all = (await edits.page(q, 100, context)).items.map((row) => `${row.path}:${row.id}`);
		expect(seen).toEqual(all);
		expect(all.slice(0, 4)).toEqual(["p/2:e008", "p/2:e005", "p/2:e002", "p/1:e007"]);
		expect((await edits.page(q, 4, context)).next).toBeDefined();
		expect((await edits.page(query(Edits), 10, context)).next).toBeUndefined();
	});

	// D83: a bound `LIMIT ?` made SQLite compile a page's statement at every page.
	it.skipIf(!COUNTS_COMPILES)(
		"pages of other sizes compile nothing once their statements are prepared (skipped where node:sqlite has no setAuthorizer)",
		async () => {
			const counting = await compileCountingStore();
			const edits = await filled(10, tableOwner(), counting.store);
			const q = query(Edits).orderBy((e) => e.at, "desc");
			const first = await edits.page(q, 2, context);
			await edits.page(q, 2, context, { after: first.next! });
			const before = counting.compiles();
			const sizes = [
				(await edits.page(q, 7, context)).items.length,
				(await edits.page(q, 3, context, { after: first.next! })).items.length,
			];
			expect([sizes, counting.compiles() - before]).toEqual([[7, 3], 0]);
		},
	);

	it("rows reads every page; count counts", async () => {
		const edits = await filled(250);
		const ids: string[] = [];
		for await (const row of edits.rows(
			query(Edits).where((e) => gte(e.at, 10)),
			context,
		))
			ids.push(row.id as string);
		expect(ids).toHaveLength(240);
		expect(ids[0]).toBe("e010");
		expect(
			await edits.count(
				query(Edits).where((e) => eq(e.path, "p/0")),
				context,
			),
		).toBe(84);
		expect(
			await edits.count(
				query(Edits).where((e) => isNull(e.note)),
				context,
			),
		).toBe(250);
	});

	it("refuses a query of another table, a bad limit and a foreign cursor before the backend", async () => {
		const edits = await filled(1);
		const Other = defineTable("other", { version: 1, columns: { id: str() }, key: ["id"] });
		expect(await rejection(edits.page(query(Other) as never, 1, context))).toMatchObject({ reason: "args" });
		expect(await rejection(edits.page(query(Edits), 0, context))).toMatchObject({ reason: "args" });
		expect(await rejection(edits.page(query(Edits), 1.5, context))).toMatchObject({ reason: "args" });
		expect(await rejection(edits.page(query(Edits), 1, context, { after: "x" }))).toMatchObject({ reason: "args" });
	});

	it("reads go through the store's guard: refused once the store closed", async () => {
		const edits = await filled(1);
		await store.close(context);
		expect(await rejection(edits.get({ id: "e000" }, context))).toMatchObject({ code: "released" });
	});
});

const Links = defineTable("links", {
	version: 1,
	columns: { workspace: str(), thing: str(), at: int() },
	key: ["workspace", "thing"],
});

/** `keys` workspaces w00000.., each with `per(i)` links t00..; on `on`. */
async function linked(on: ChordStore, keys: number, per: (index: number) => number): Promise<TableHandle> {
	store = on;
	const links = await tableIn(store, Links);
	const staged: StagedWrite[] = [];
	const changes = new TableChanges(links, staged);
	for (let i = 0; i < keys; i++) {
		for (let j = 0; j < per(i); j++)
			changes.put({ workspace: workspaceKey(i), thing: `t${String(j).padStart(2, "0")}`, at: (i * 7 + j) % 13 });
	}
	await store.commit(staged, { admit: () => true, adopt: () => {} }, context);
	return links;
}

function workspaceKey(index: number): string {
	return `w${String(index).padStart(5, "0")}`;
}

/** Each link as `workspace/thing`. */
function linkNames(rows: readonly { readonly [column: string]: unknown }[]): string[] {
	return rows.map((row) => `${row.workspace}/${row.thing}`);
}

function keysOf(count: number): string[] {
	return Array.from({ length: count }, (_, index) => workspaceKey(index));
}

describe("rows over a list of keys (ERNDL-1403)", () => {
	it("pages by 100, or by the values the condition's lists bind when they are more", () => {
		expect(rowsPage(query(Links))).toBe(100);
		expect(rowsPage(query(Links).where((l) => inArray(l.workspace, keysOf(99))))).toBe(100);
		const both = query(Links).where((l) => and(inArray(l.workspace, keysOf(150)), inArray(l.thing, ["t00", "t01"])));
		expect(rowsPage(both)).toBe(152);
	});

	// On main every page bound the whole list: 1,000 keys over 30 pages 30,000 values, 4,000 over 120 pages 480,000.
	it("binds at most n + rows values over all its pages, not n per 100 rows", async () => {
		for (const keys of [1_000, 2_000, 4_000]) {
			const counting = await listCountingStore();
			const links = await linked(counting.store, keys, () => 3);
			const q = query(Links).where((l) => inArray(l.workspace, keysOf(keys)));
			let rows = 0;
			for await (const _ of links.rows(q, context)) rows++;
			expect([rows, counting.listed()]).toEqual([3 * keys, 3 * keys]);
			await store.close(context);
		}
	});

	// Round 1 of ERNDL-1406 (Astra): the arms bound a second list once per arm (708 values where n + rows is 502).
	it("binds each of two lists once a page, the arms reading them from one place", async () => {
		const counting = await listCountingStore();
		const links = await linked(counting.store, 2, () => 200);
		const ats = Array.from({ length: 13 }, (_, at) => at);
		const q = query(Links).where((l) => and(inArray(l.workspace, keysOf(2)), inArray(l.at, ats)));
		let rows = 0;
		for await (const _ of links.rows(q, context)) rows++;
		// 400 rows in pages of 100 (15 values listed): 4 pages, each binding both lists once.
		expect([rowsPage(q), rows, counting.listed()]).toEqual([100, 400, 60]);
	});

	it("binds a short list once per 100 rows", async () => {
		const counting = await listCountingStore();
		const links = await linked(counting.store, 10, () => 30);
		let rows = 0;
		for await (const _ of links.rows(
			query(Links).where((l) => inArray(l.workspace, keysOf(10))),
			context,
		))
			rows++;
		expect([rows, counting.listed()]).toEqual([300, 30]);
	});

	it("reads every row once, in the query's order, across pages that split a key's rows and skip keys without rows", async () => {
		// 0 to 4 links a key: 250 keys, 500 rows, pages of 262 (the list's length): every fifth key and the last twelve
		// listed have none; the first 130 keys hold 260 rows, so the first page ends inside w00132's two rows.
		const links = await linked(await memoryStore(), 250, (index) => index % 5);
		const keys = keysOf(262);
		const byKey = query(Links).where((l) => inArray(l.workspace, keys));
		const first = await links.page(byKey, rowsPage(byKey), context);
		const second = await links.page(byKey, rowsPage(byKey), context, { after: first.next! });
		const [firstNames, secondNames] = [linkNames(first.items), linkNames(second.items)];
		expect([firstNames.length, firstNames.at(-1), secondNames[0]]).toEqual([262, "w00132/t00", "w00132/t01"]);
		for (const q of [
			byKey,
			query(Links)
				.where((l) => and(inArray(l.workspace, keys), gte(l.at, 3)))
				.orderBy((l) => l.at, "desc"),
		]) {
			const read: { readonly [column: string]: unknown }[] = [];
			for await (const row of links.rows(q, context)) read.push(row);
			const whole = linkNames((await links.page(q, 1_000, context)).items);
			expect(linkNames(read)).toEqual(whole);
			expect(new Set(whole).size).toBe(whole.length);
		}
		expect((await links.page(query(Links), 1_000, context)).items).toHaveLength(500);
	});
});

describe("rows within one key (ERNDL-1406)", () => {
	// Before, each page tested the cursor row by row over the key's rows before it: 3,000 rows, 49,500 visits.
	it("reads one key's rows in pages that seek to their cursor: about one visit a row", async () => {
		const counting = await visitCountingStore();
		const links = await linked(counting.store, 1, () => 3_000);
		const before = counting.visits();
		let rows = 0;
		for await (const _ of links.rows(
			query(Links).where((l) => eq(l.workspace, workspaceKey(0))),
			context,
		))
			rows++;
		// 30 pages of 100, each but the last fetching 101 rows (whether more follow): 29 visits more.
		expect([rows, counting.visits() - before]).toEqual([3_000, 3_029]);
	});
});

describe("unreadable cells", () => {
	it("a json cell of a newer version fails the owner and the read, the data intact", async () => {
		const owner = tableOwner();
		const edits = await filled(1, owner);
		await store.read((executor) => executor.run(`UPDATE "app.store:edits" SET "meta$v" = 2`), context);
		const error = await rejection(edits.get({ id: "e000" }, context));
		expect(error).toMatchObject({ code: "unavailable" });
		expect(owner.failures).toHaveLength(1);
		expect(await store.read((executor) => executor.get(`SELECT meta FROM "app.store:edits"`), context)).toEqual({
			meta: '{"a":0}',
		});
	});
});

describe("the version fence of old handles (R15, slice 7b §5)", () => {
	it("refuses reads through a handle older than the stored table: released/version", async () => {
		store = await memoryStore();
		const old = await tableIn(store, Edits);
		const V2 = evolveTable(Edits, (t) => t.rename("note", "comment"));
		await tableIn(store, V2);
		const refused = { code: "released", reason: "version" };
		expect(await rejection(old.get({ id: "e0" }, context))).toMatchObject(refused);
		expect(await rejection(old.count(query(Edits), context))).toMatchObject(refused);
		expect(() => old.assertVersion()).toThrow("the store has version 2");
	});
});

describe("the version fence against a migration in flight (fix round 1, Sol 8)", () => {
	it("refuses an old handle's read made while the migration's commit runs, rather than issuing obsolete SQL", async () => {
		const V1 = defineTable("race", { version: 1, columns: { id: str(), old: str() }, key: ["id"] });
		const V2 = evolveTable(V1, (t) => t.rename("old", "new"));
		store = await memoryStore();
		const old = await tableIn(store, V1);
		const held = holdNextCommit(store);
		const changing = tableIn(store, V2);
		await held.entered;
		const reading = rejection(old.get({ id: "x" }, context));
		held.release();
		await changing;
		expect(await reading).toMatchObject({ code: "released", reason: "version" });
		expect(() => store.assertUsable()).not.toThrow();
	});
});
