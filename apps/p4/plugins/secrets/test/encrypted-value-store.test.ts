// Ciphertext persistence: exact binding checks, atomic replacement, safe provisional discard and restart.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { openNodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	openStore,
	type P4Principal,
	PluginError,
	type PluginFacet,
	type Reference,
	Server,
	sqliteBackend,
	type ThingId,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { EncryptedValueStore, serveEncryptedValueStore } from "../encrypted-value-store.ts";
import { messages } from "../messages.ts";
import { secretsPlugin } from "../plugin.ts";

const STORE_PLUGIN: PluginFacet<P4Principal> = {
	name: "p4.secrets",
	facet: defineFacet((host) => serveEncryptedValueStore(host)),
};

type ValueRow = {
	readonly reference: string;
	readonly tokenHash: string;
	readonly thing: ThingId;
	readonly vault: ThingId;
	readonly keyReference: string;
	readonly nonce: string;
	readonly ciphertext: string;
	readonly tag: string;
};

const FIRST: ValueRow = {
	reference: "reference",
	tokenHash: "token-hash",
	thing: ids.thing("thing"),
	vault: ids.thing("vault"),
	keyReference: "key-1",
	nonce: "nonce-1",
	ciphertext: "ciphertext-1",
	tag: "tag-1",
};

const SECOND: ValueRow = {
	...FIRST,
	keyReference: "key-2",
	nonce: "nonce-2",
	ciphertext: "ciphertext-2",
	tag: "tag-2",
};

function association(row: ValueRow) {
	return { reference: row.reference, tokenHash: row.tokenHash, thing: row.thing, vault: row.vault };
}

function sameRow(row: ValueRow | null, expected: ValueRow): boolean {
	return (
		row !== null &&
		row.reference === expected.reference &&
		row.tokenHash === expected.tokenHash &&
		row.thing === expected.thing &&
		row.vault === expected.vault &&
		row.keyReference === expected.keyReference &&
		row.nonce === expected.nonce &&
		row.ciphertext === expected.ciphertext &&
		row.tag === expected.tag
	);
}

const ERROR_MESSAGES = {
	"access-denied": { text: "Secret access denied", message: messages.message("accessDenied") },
	"item-missing": { text: "Secret value is missing", message: messages.message("itemMissing") },
} as const;

async function refused(promise: Promise<unknown>, code: keyof typeof ERROR_MESSAGES) {
	await assert.rejects(promise, (error: unknown) => {
		assert.ok(error instanceof PluginError);
		assert.equal(error.code, secretsPlugin.id(code));
		assert.equal(error.message, ERROR_MESSAGES[code].text);
		assert.deepEqual(error.details, { message: ERROR_MESSAGES[code].message });
		return true;
	});
}

async function temporaryStore(t: TestContext) {
	const root = await mkdtemp(join(tmpdir(), "p4-secret-values-"));
	t.after(() => rm(root, { recursive: true, force: true }));
	return join(root, "store.sqlite");
}

async function openValues(path: string, writer = "writer") {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<P4Principal>({
		address: Server(),
		principal: { kind: "server" },
		store,
		onError: (error) => assert.fail(`secret values host error: ${error.kind}`),
	});
	const loaded = await host.load([STORE_PLUGIN], context);
	if (loaded.failed.length > 0) {
		await host.close(context);
		await store.close(context);
		throw new Error("secret values plugin failed", { cause: loaded.failed[0]!.error });
	}
	const values = await host.get(EncryptedValueStore, {}, context);
	await values.beginWrites({ writer }, context);
	return {
		values,
		close: async () => {
			await host.close(context);
			await store.close(context);
		},
	};
}

async function current(values: Reference<typeof EncryptedValueStore>, expected: ValueRow): Promise<void> {
	assert.ok(sameRow(await values.read(association(expected), context), expected), "stored row changed");
}

describe("the encrypted value store", () => {
	it("keeps one row scoped to its exact token, thing and vault", async (t) => {
		const world = await openValues(await temporaryStore(t));
		try {
			assert.deepEqual(await world.values.insert({ writer: "writer", row: FIRST }, context), { kind: "inserted" });
			assert.deepEqual(await world.values.insert({ writer: "writer", row: SECOND }, context), { kind: "collision" });
			await current(world.values, FIRST);

			for (const changed of [
				{ ...association(FIRST), tokenHash: "another-token-hash" },
				{ ...association(FIRST), thing: ids.thing("another-thing") },
				{ ...association(FIRST), vault: ids.thing("another-vault") },
			]) {
				await refused(world.values.read(changed, context), "access-denied");
			}

			await refused(
				world.values.remove({ ...association(FIRST), tokenHash: "another-token-hash" }, context),
				"access-denied",
			);
			await current(world.values, FIRST);
			await world.values.remove(association(FIRST), context);
			await world.values.remove(association(FIRST), context);
			assert.equal(await world.values.read(association(FIRST), context), null);

			await world.values.beginWrites({ writer: "next-writer" }, context);
			const next = { ...FIRST, reference: "next-reference" };
			assert.deepEqual(await world.values.insert({ writer: "writer", row: next }, context), { kind: "changed" });
			assert.equal(await world.values.read(association(next), context), null);
			assert.deepEqual(await world.values.insert({ writer: "next-writer", row: next }, context), {
				kind: "inserted",
			});
		} finally {
			await world.close();
		}
	});

	it("replaces the complete row and discards only the exact association", async (t) => {
		const world = await openValues(await temporaryStore(t));
		try {
			await world.values.insert({ writer: "writer", row: FIRST }, context);
			await world.values.replace({ row: SECOND }, context);
			await current(world.values, SECOND);
			await refused(
				world.values.replace({ row: { ...SECOND, thing: ids.thing("another-thing") } }, context),
				"access-denied",
			);
			for (const changed of [
				{ ...association(SECOND), tokenHash: "another-token-hash" },
				{ ...association(SECOND), thing: ids.thing("another-thing") },
				{ ...association(SECOND), vault: ids.thing("another-vault") },
			]) {
				await world.values.discard(changed, context);
				await current(world.values, SECOND);
			}
			await world.values.discard(association(SECOND), context);
			assert.equal(await world.values.read(association(SECOND), context), null);
			await refused(world.values.replace({ row: SECOND }, context), "item-missing");
		} finally {
			await world.close();
		}
	});

	it("keeps ciphertext across a process restart", async (t) => {
		const path = await temporaryStore(t);
		const first = await openValues(path);
		try {
			await first.values.insert({ writer: "writer", row: FIRST }, context);
		} finally {
			await first.close();
		}

		const restarted = await openValues(path);
		try {
			await current(restarted.values, FIRST);
		} finally {
			await restarted.close();
		}
	});
});
