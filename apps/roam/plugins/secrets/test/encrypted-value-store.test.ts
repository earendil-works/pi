// Ciphertext persistence: exact binding checks, atomic replacement, safe provisional discard and restart.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { NodeSqliteDatabase, openNodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	openStore,
	type PiRoamPrincipal,
	PluginError,
	type PluginFacet,
	type Reference,
	Server,
	sqliteBackend,
	type ThingId,
} from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { pages, recorded } from "../../../test/things/plans.ts";
import { EncryptedValueStore, serveEncryptedValueStore } from "../encrypted-value-store.ts";
import { messages } from "../messages.ts";
import { secretsPlugin } from "../plugin.ts";

const STORE_PLUGIN: PluginFacet<PiRoamPrincipal> = {
	name: "pi.secrets",
	facet: defineFacet((host) => serveEncryptedValueStore(host)),
};

type ValueRow = {
	readonly token: string;
	readonly thing: ThingId;
	readonly vault: ThingId;
	readonly nonce: string;
	readonly ciphertext: string;
	readonly tag: string;
};

const FIRST: ValueRow = {
	token: "token",
	thing: ids.thing("thing"),
	vault: ids.thing("vault"),
	nonce: "nonce-1",
	ciphertext: "ciphertext-1",
	tag: "tag-1",
};

const SECOND: ValueRow = {
	...FIRST,
	nonce: "nonce-2",
	ciphertext: "ciphertext-2",
	tag: "tag-2",
};

function association(row: ValueRow) {
	return { token: row.token, thing: row.thing };
}

function sameRow(row: ValueRow | null, expected: ValueRow): boolean {
	return (
		row !== null &&
		row.token === expected.token &&
		row.thing === expected.thing &&
		row.vault === expected.vault &&
		row.nonce === expected.nonce &&
		row.ciphertext === expected.ciphertext &&
		row.tag === expected.tag
	);
}

const ERROR_MESSAGES = {
	"access-denied": { text: "Secret access denied", message: messages.message("accessDenied") },
	"item-missing": { text: "Secret value is missing", message: messages.message("itemMissing") },
	"key-missing": { text: "Secret vault key is missing", message: messages.message("keyMissing") },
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
	const root = await mkdtemp(join(tmpdir(), "pi-roam-secret-values-"));
	t.after(() => rm(root, { recursive: true, force: true }));
	return join(root, "store.sqlite");
}

async function openValues(path: string) {
	return serveValues(await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context));
}

async function serveValues(store: Awaited<ReturnType<typeof openStore>>) {
	const host = createHost<PiRoamPrincipal>({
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
	it("pages the inventory by token without selecting ciphertext or sorting", async () => {
		const recording = recorded(/pi\.secrets\.encrypted-values/);
		const store = await openStore(sqliteBackend(new NodeSqliteDatabase(recording.database)), context);
		const { values, close } = await serveValues(store);
		try {
			await values.registerKey({ vault: FIRST.vault, fingerprint: "a".repeat(64) }, context);
			await values.insert({ row: FIRST }, context);
			await values.insert({ row: { ...SECOND, token: "next" } }, context);
			for (const read of pages(values.bindings.all, {})) {
				const plans = await recording.plansOf(read);
				assert.ok(plans.every((steps) => steps.every((step) => !step.includes("TEMP B-TREE"))));
				for (const sql of recording.reads) assert.doesNotMatch(sql, /\b(?:ciphertext|nonce|tag)\b/);
			}
		} finally {
			await close();
		}
	});

	it("keeps one row scoped to its exact token and thing", async (t) => {
		const world = await openValues(await temporaryStore(t));
		try {
			await world.values.registerKey({ vault: FIRST.vault, fingerprint: "a".repeat(64) }, context);
			assert.deepEqual(await world.values.insert({ row: FIRST }, context), { kind: "inserted" });
			assert.deepEqual(await world.values.insert({ row: SECOND }, context), { kind: "collision" });
			await current(world.values, FIRST);

			await refused(
				world.values.read({ ...association(FIRST), thing: ids.thing("another-thing") }, context),
				"access-denied",
			);

			await refused(
				world.values.remove({ ...association(FIRST), thing: ids.thing("another-thing") }, context),
				"access-denied",
			);
			await current(world.values, FIRST);
			await world.values.remove({ ...association(FIRST), token: "another-token" }, context);
			await current(world.values, FIRST);
			await world.values.remove(association(FIRST), context);
			await world.values.remove(association(FIRST), context);
			assert.equal(await world.values.read(association(FIRST), context), null);
		} finally {
			await world.close();
		}
	});

	it("replaces the complete row and discards only the exact association", async (t) => {
		const world = await openValues(await temporaryStore(t));
		try {
			await world.values.registerKey({ vault: FIRST.vault, fingerprint: "a".repeat(64) }, context);
			await world.values.insert({ row: FIRST }, context);
			await world.values.replace({ row: SECOND }, context);
			await current(world.values, SECOND);
			await refused(
				world.values.replace({ row: { ...SECOND, thing: ids.thing("another-thing") } }, context),
				"access-denied",
			);
			assert.equal(
				await world.values.replace({ row: { ...SECOND, vault: ids.thing("another-vault") } }, context),
				false,
			);
			await world.values.discard({ ...association(SECOND), thing: ids.thing("another-thing") }, context);
			await current(world.values, SECOND);
			await world.values.discard(association(SECOND), context);
			assert.equal(await world.values.read(association(SECOND), context), null);
			await refused(world.values.replace({ row: SECOND }, context), "item-missing");
		} finally {
			await world.close();
		}
	});

	it("never discards a destination row from an earlier source snapshot", async (t) => {
		const world = await openValues(await temporaryStore(t));
		const { values } = world;
		try {
			await values.registerKey({ vault: FIRST.vault, fingerprint: "a".repeat(64) }, context);
			await values.insert({ row: FIRST }, context);
			const vault = ids.thing("destination");
			await values.advance({ kind: "prepare", vault }, context);
			await values.advance({ kind: "verify", target: { vault, fingerprint: "b".repeat(64) } }, context);
			await values.advance({ kind: "switch" }, context);
			await values.remove(association(FIRST), context);
			const fresh = { ...SECOND, vault };
			assert.deepEqual(await values.insert({ row: fresh }, context), { kind: "inserted" });
			await values.discard({ ...association(FIRST), vault: FIRST.vault }, context);
			await current(values, fresh);
		} finally {
			await world.close();
		}
	});

	it("keeps ciphertext and the immutable active vault across a restart", async (t) => {
		const path = await temporaryStore(t);
		const first = await openValues(path);
		const key = { vault: FIRST.vault, fingerprint: "a".repeat(64) };
		try {
			assert.equal((await first.values.vaultSelection({}, context)).primaryVault, null);
			await first.values.registerKey(key, context);
			await first.values.insert({ row: FIRST }, context);
		} finally {
			await first.close();
		}

		const restarted = await openValues(path);
		try {
			await current(restarted.values, FIRST);
			await restarted.values.registerKey(key, context);
			await refused(restarted.values.registerKey({ ...key, fingerprint: "b".repeat(64) }, context), "key-missing");
			await refused(
				restarted.values.registerKey({ ...key, vault: ids.thing("another-vault") }, context),
				"key-missing",
			);
			assert.deepEqual((await restarted.values.vaultSelection({}, context)).primaryVault, key);
		} finally {
			await restarted.close();
		}
	});
});
