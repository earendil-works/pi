// Tests of the outbox (slice 6a §2; decisions "The outbox is optional, internal and versioned", small items 3-4): on,
// off and kept across opens, switched on an open store in the commit queue, its commits in their recorded form, `trim`
// and its floor, and the format check.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context, withAbortSignal } from "../../src/context/index.ts";
import { openNodeSqliteDatabase } from "../../src/sqlite/node.ts";
import { sqliteBackend } from "../../src/store/backend.ts";
import { changeDocument, createDocument } from "../../src/store/engine.ts";
import { OUTBOX_FORMAT } from "../../src/store/outbox.ts";
import { TABLES } from "../../src/store/schema.ts";
import { type ChordStore, openStore } from "../../src/store/store.ts";
import { COUNTS_COMPILES } from "../sqlite/helpers.ts";
import { compileCountingStore, memoryStore, rejection } from "../support.ts";

const ADDRESS = { namespace: "chord", owner: "app.store", kind: "notes", key: "" };
const BASE = { version: 1, fingerprint: "0000000000000000", value: { n: 0 } };
const OPEN = { admit: () => true, adopt: () => {} };

/** Creates the singleton at `ADDRESS` (with `key`) in one commit. */
async function created(store: ChordStore, key = ""): Promise<void> {
	await store.commit([createDocument({ ...ADDRESS, key }, BASE, JSON.stringify(BASE.value))], OPEN, context);
}

let directory: string | undefined;

afterEach(async () => {
	if (directory !== undefined) await rm(directory, { recursive: true, force: true });
	directory = undefined;
});

/** A store on a fresh file, reopened by `open`. */
async function onFile() {
	directory = await mkdtemp(join(tmpdir(), "chord-outbox-"));
	const path = join(directory, "store.sqlite");
	return async (outbox?: boolean) =>
		await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context, { outbox });
}

describe("the outbox", () => {
	it("is off for a new store, on from the seq it is turned on at, kept when omitted, dropped when turned off", async () => {
		const open = await onFile();
		let store = await open();
		await created(store);
		await store.close(context);
		store = await open(true);
		expect(store.outbox?.floor).toBe(1);
		const id = 2;
		const ops = [["s", ["n"], 2]] as const;
		await store.commit(
			[changeDocument(id, 1, { kind: "delta", version: 1, ops }, JSON.stringify(ops))],
			OPEN,
			context,
		);
		await store.close(context);
		store = await open();
		expect(await store.outbox!.read(1, 10, context)).toEqual([
			{
				seq: 2,
				nextId: 3,
				writes: [{ kind: "document.change", id, revision: 1, content: { kind: "delta", version: 1, ops } }],
			},
		]);
		expect(await rejection(store.outbox!.read(0, 10, context))).toMatchObject({ code: "invalid", reason: "args" });
		expect(await rejection(store.outbox!.read(3, 10, context))).toMatchObject({ code: "invalid", reason: "args" });
		await store.close(context);
		store = await open(false);
		expect(store.outbox).toBeUndefined();
		await store.close(context);
	});

	it("switches on an open store from its lastSeq, and off dropping what it recorded; kept across opens", async () => {
		const open = await onFile();
		let store = await open();
		await created(store, "a");
		await store.setOutbox(true, context);
		expect(store.outbox?.floor).toBe(1);
		await created(store, "b");
		expect((await store.outbox!.read(1, 10, context)).map((commit) => commit.seq)).toEqual([2]);
		// Asking for the current setting changes nothing.
		await store.setOutbox(true, context);
		expect((await store.outbox!.read(1, 10, context)).map((commit) => commit.seq)).toEqual([2]);
		await store.close(context);
		store = await open();
		expect(store.outbox?.floor).toBe(1);
		await store.setOutbox(false, context);
		expect(store.outbox).toBeUndefined();
		// Dropped from the table itself, not only past a floor (Astra, 2026-11-27: without the DELETE every test passed).
		expect(await store.read((executor) => executor.all(`SELECT seq FROM ${TABLES.outbox}`), context)).toEqual([]);
		await created(store, "c");
		await store.close(context);
		store = await open();
		expect(store.outbox).toBeUndefined();
		// On again: from the head, nothing of before.
		await store.setOutbox(true, context);
		expect(store.outbox?.floor).toBe(3);
		expect(await store.outbox!.read(3, 10, context)).toEqual([]);
		await store.close(context);
	});

	it("a trim of an outbox switched off since writes nothing over the current one", async () => {
		const open = await onFile();
		let store = await open(true);
		await created(store, "a");
		await created(store, "b");
		const old = store.outbox!;
		// Reviewer's reproduction (Opus, 2026-11-27): an upload holding the old outbox trimmed it after the outbox was
		// switched off and on; its floor overwrote the new outbox's, which after a reopen claimed commit 3, never
		// recorded, and the next batch skipped it.
		await store.setOutbox(false, context);
		await created(store, "c");
		await store.setOutbox(true, context);
		await created(store, "d");
		await old.trim(2, context);
		expect(old.floor).toBe(0);
		await store.close(context);
		store = await open();
		expect(store.outbox?.floor).toBe(3);
		expect((await store.outbox!.read(3, 10, context)).map((commit) => commit.seq)).toEqual([4]);
		await store.close(context);
	});

	it("records a commit whole or not at all: those queued before the switch as the outbox was, those after as it is", async () => {
		const store = await memoryStore();
		const before = created(store, "before");
		const switched = store.setOutbox(true, context);
		const after = created(store, "after");
		await Promise.all([before, switched, after]);
		expect(store.outbox?.floor).toBe(1);
		const recorded = await store.outbox!.read(1, 10, context);
		expect(recorded.map((commit) => commit.seq)).toEqual([2]);
		expect(recorded[0]!.writes[0]).toMatchObject({ kind: "document.create", record: { key: "after" } });
	});

	it("does not switch for a caller that gave up before its turn, and answers what happened", async () => {
		const store = await memoryStore({ outbox: true });
		await created(store, "a");
		// Reviewer's reproduction (Astra, 2026-11-27): an already aborted switch off rejected, and the outbox was off.
		const aborted = withAbortSignal(AbortSignal.abort(), context);
		await expect(store.setOutbox(false, aborted)).rejects.toThrow();
		expect(store.outbox).toBeDefined();
		expect((await store.outbox!.read(0, 10, context)).map((commit) => commit.seq)).toEqual([1]);
		// One that gives up after asking, before its turn came: no switch either.
		const controller = new AbortController();
		const switching = store.setOutbox(false, withAbortSignal(controller.signal, context));
		controller.abort();
		await expect(switching).rejects.toThrow();
		expect(store.outbox).toBeDefined();
		// And without giving up, the switch happens.
		await store.setOutbox(false, context);
		expect(store.outbox).toBeUndefined();
		await store.close(context);
	});

	it("refuses a switch on a closed store", async () => {
		const store = await memoryStore();
		await store.close(context);
		expect(await rejection(store.setOutbox(true, context))).toMatchObject({ code: "released" });
	});

	it("records creations with their ids and seqs; trim is idempotent and refuses beyond lastSeq", async () => {
		const store = await memoryStore({ outbox: true });
		await created(store);
		const [commit] = await store.outbox!.read(0, 10, context);
		expect(commit!.writes[0]).toMatchObject({
			kind: "document.create",
			record: { id: 2, createdAt: 1, ...ADDRESS },
			base: BASE,
		});
		await store.outbox!.trim(1, context);
		await store.outbox!.trim(1, context);
		expect(store.outbox!.floor).toBe(1);
		expect(await store.outbox!.read(1, 10, context)).toEqual([]);
		expect(await rejection(store.outbox!.trim(2, context))).toMatchObject({ code: "invalid", reason: "args" });
	});

	// D83: a bound `LIMIT ?` made SQLite compile the read's statement at every call (sync reads it per batch).
	it.skipIf(!COUNTS_COMPILES)(
		"a read of another limit compiles nothing once its statement is prepared (skipped where node:sqlite has no setAuthorizer)",
		async () => {
			const { store, compiles } = await compileCountingStore({ outbox: true });
			await created(store);
			await created(store, "b");
			await store.outbox!.read(0, 1, context);
			const before = compiles();
			expect([(await store.outbox!.read(0, 5, context)).length, compiles() - before]).toEqual([2, 0]);
			await store.close(context);
		},
	);

	it("overlapping trims run one at a time: the stored floor never moves back and equals the one in memory", async () => {
		const open = await onFile();
		let store = await open(true);
		for (let i = 0; i < 11; i++) await created(store, `k${i}`);
		await Promise.all([store.outbox!.trim(9, context), store.outbox!.trim(3, context)]);
		expect(store.outbox!.floor).toBe(9);
		await store.close(context);
		store = await open();
		expect(store.outbox!.floor).toBe(9);
		expect(await rejection(store.outbox!.read(3, 10, context))).toMatchObject({ code: "invalid", reason: "args" });
		expect((await store.outbox!.read(9, 10, context)).map(({ seq }) => seq)).toEqual([10, 11]);
		await store.close(context);
	});

	it("a read waits for a trim whose commit has not returned: the trimmed floor refuses it, never an empty page", async () => {
		const db = await openNodeSqliteDatabase(":memory:");
		const transaction = db.transaction.bind(db);
		const entered = Promise.withResolvers<void>();
		const gate = Promise.withResolvers<void>();
		const store = await openStore(sqliteBackend(db), context, { outbox: true });
		await created(store);
		// The trim's DELETE committed; its transaction has not returned (the floor in memory is still 0).
		db.transaction = async (fn) => {
			const result = await transaction(fn);
			entered.resolve();
			await gate.promise;
			return result;
		};
		const trim = store.outbox!.trim(1, context);
		await entered.promise;
		db.transaction = transaction;
		const read = rejection(store.outbox!.read(0, 100, context));
		gate.resolve();
		await trim;
		expect(await read).toMatchObject({ code: "invalid", reason: "args" });
		await store.close(context);
	});

	it("a trim waits for a read in flight: the read gets the commits it was admitted for", async () => {
		const db = await openNodeSqliteDatabase(":memory:");
		const store = await openStore(sqliteBackend(db), context, { outbox: true });
		await created(store);
		const all = db.all.bind(db);
		const entered = Promise.withResolvers<void>();
		const gate = Promise.withResolvers<void>();
		db.all = (async (sql: string, ...params: never[]) => {
			entered.resolve();
			await gate.promise;
			return all(sql, ...params);
		}) as typeof db.all;
		const read = store.outbox!.read(0, 100, context);
		await entered.promise;
		db.all = all;
		const trim = store.outbox!.trim(1, context);
		gate.resolve();
		expect((await read).map(({ seq }) => seq)).toEqual([1]);
		await trim;
		expect(store.outbox!.floor).toBe(1);
		await store.close(context);
	});

	it("a commit stored in a newer format is refused unavailable; the data stays", async () => {
		const open = await onFile();
		let store = await open(true);
		await created(store);
		await store.close(context);
		const db = await openNodeSqliteDatabase(join(directory!, "store.sqlite"));
		await db.run(`UPDATE ${TABLES.outbox} SET format = ? WHERE seq = 1`, OUTBOX_FORMAT + 1);
		await db.close();
		store = await open();
		expect(await rejection(store.outbox!.read(0, 10, context))).toMatchObject({
			code: "unavailable",
			message: expect.stringContaining(`format ${OUTBOX_FORMAT + 1}`),
		});
		expect(await rejection(store.outbox!.read(0, 10, context))).toMatchObject({ code: "unavailable" });
		await store.close(context);
	});
});
