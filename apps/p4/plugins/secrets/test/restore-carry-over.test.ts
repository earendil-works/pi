// The vault's part of a restore's carry-over (`restore-carry-over.ts`), on p4's real server: a Pi's server store is
// backed up with a secret in it and restored into a new Pi's data directory, as the backup plugin's restore does:
// - the new Pi exports its vault selection, and a value it sealed before the restore opens on the restored Pi;
// - the restored Pi's own key missing (restored onto another machine), applying adopts the carried vault: the restored
//   values, unreadable here, are dropped (missing, so their things ask to sign in again), and new secrets are kept;
//   applying again changes nothing;
// - the restored Pi's own key here (restored on the machine it ran on), applying keeps its vault and its values;
// - a record that is no vault fails the carry-over's schema (the backup plugin drops it); a vault whose key is not
//   here is refused, the selection unchanged.

import assert from "node:assert/strict";
import { copyFile, mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { encodeSnapshot } from "@earendil-works/chord/sync";
import { checkValue, BACKGROUND_CONTEXT as context, type ThingId, until } from "@earendil-works/p4/v1";
import { NotesKind } from "@earendil-works/p4/v1/notes";
import { FileSystemSyncRemote, NodeExecutionEnv, OneThing, ServerRuntime } from "@earendil-works/p4/v1/server";
import { RestoreCarryOvers } from "@earendil-works/p4/v1/server/backup";
import { type TestServer, testServer, thingsStore, within } from "@earendil-works/p4/v1/testing";
import { restoreServerStore } from "../../../test/server-restore.ts";
import { type Sealed, Secrets, withSecret } from "../contract.server.ts";
import { FileVaultKind } from "../contract.ts";
import { EncryptedValueStore } from "../encrypted-value-store.ts";
import { fileVaultKeyPath } from "../file-vault.ts";
import { secretsPlugin } from "../plugin.ts";

/** The vault carry-over's name. */
const VAULT = secretsPlugin.id("vault");

/** What a case gets: the restored Pi and what came before it. */
type Restored = {
	/** The restored Pi, on the new Pi's data directory. */
	readonly server: TestServer;
	/** The old Pi's thing and its secret's token, restored with its store. */
	readonly old: { readonly thing: ThingId; readonly token: string; readonly vault: ThingId; readonly dataDir: string };
	/** The new Pi's exported vault record and a value it sealed, both from before the restore. */
	readonly carried: unknown;
	readonly sealed: Sealed;
};

/** The old Pi's secret. */
const OLD_VALUE = Uint8Array.of(41, 19, 12);

/**
 * Runs `test` on a restore: an old Pi keeps a secret and backs its server store up; a new Pi exports its vault record
 * and seals a value, stops, and its server store is replaced by the old Pi's (`beforeStart` runs then, on the old and
 * new data directories); then it starts again, restored.
 */
async function withRestore(
	test: (restored: Restored) => Promise<void>,
	beforeStart: (oldDataDir: string, newDataDir: string, vault: ThingId) => Promise<void> = async () => {},
): Promise<void> {
	// Leave room for the servers' Unix sockets on macOS.
	const root = await realpath(await mkdtemp(join(tmpdir(), "p4-c-")));
	try {
		const folder = join(root, "backup");
		await mkdir(folder, { mode: 0o700 });
		const env = new NodeExecutionEnv({ cwd: root });
		const remote = new FileSystemSyncRemote(env, folder);
		const oldPi = await testServer({}, context);
		let fresh: TestServer | undefined;
		try {
			const things = await thingsStore(oldPi.host, context);
			const by = { kind: "plugin", plugin: secretsPlugin.name } as const;
			const thing = await things.make(
				{ kind: NotesKind.name, workspace: things.pi, name: "Old", input: {}, by },
				context,
			);
			const one = await oldPi.host.get(OneThing, { kind: FileVaultKind.name }, context);
			const vault = await until(one.thing, (value) => value !== "", within("the old Pi's vault", context));
			const token = await (await oldPi.host.get(Secrets, {}, context)).put({ thing, value: OLD_VALUE }, context);
			const { store } = (await oldPi.host.registry(ServerRuntime, context)).value;
			const snapshot = encodeSnapshot(store.export(context));
			await remote.putBatch("server-device", 0, store.lastSeq, "device", snapshot, context, { archive: true });

			fresh = await testServer({}, context);
			const newPi = fresh;
			const seeded = await newPi.host.get(OneThing, { kind: FileVaultKind.name }, context);
			await until(seeded.thing, (value) => value !== "", within("the new Pi's vault", context));
			const carryOver = (await newPi.host.registry(RestoreCarryOvers, context)).value.get(VAULT)?.value;
			assert.ok(carryOver !== undefined, "the secrets plugin contributes the vault's carry-over");
			const { carried, sealed } = await newPi.host.root(async (ctx) => {
				const secrets = await ctx.get(Secrets, {});
				return {
					carried: await carryOver.exported(ctx),
					sealed: await secrets.seal({ value: Uint8Array.of(1, 2, 3) }, ctx),
				};
			}, context);
			await newPi.stop(context);
			await rm(join(newPi.dataDir, "server"), { recursive: true, force: true });
			await restoreServerStore(newPi.dataDir, remote, env, "server-device", context);
			await beforeStart(oldPi.dataDir, newPi.dataDir, vault);
			const server = await newPi.restart(context);
			fresh = server;
			await test({ server, old: { thing, token, vault, dataDir: oldPi.dataDir }, carried, sealed });
		} finally {
			await fresh?.close(context);
			await oldPi.close(context);
		}
	} finally {
		await rm(root, { recursive: true, force: true });
	}
}

/** The vault's carry-over on `server`. */
async function vaultCarryOver(server: TestServer) {
	const carryOver = (await server.host.registry(RestoreCarryOvers, context)).value.get(VAULT)?.value;
	assert.ok(carryOver !== undefined);
	return carryOver;
}

/** Applies `record` as the vault's carry-over on `server`. */
async function apply(server: TestServer, record: unknown): Promise<void> {
	const carryOver = await vaultCarryOver(server);
	await server.host.root((ctx) => carryOver.apply(record, ctx), context);
}

/** `server`'s vault selection. */
async function selection(server: TestServer) {
	return (await server.host.get(EncryptedValueStore, {}, context)).vaultSelection({}, context);
}

/** Stores `value` for a new thing on `server` and reads it back. */
async function roundTrip(server: TestServer, value: Uint8Array): Promise<number[]> {
	const things = await thingsStore(server.host, context);
	const by = { kind: "plugin", plugin: secretsPlugin.name } as const;
	const thing = await things.make({ kind: NotesKind.name, workspace: things.pi, name: "New", input: {}, by }, context);
	const secrets = await server.host.get(Secrets, {}, context);
	const token = await secrets.put({ thing, value }, context);
	return withSecret(secrets, { thing, token }, (bytes) => [...bytes], context);
}

describe("the vault's carry-over", () => {
	it("adopts the new Pi's vault when the restored key is not here, dropping what it can't read", async () => {
		await withRestore(async ({ server, old, carried, sealed }) => {
			const secrets = await server.host.get(Secrets, {}, context);
			const locked = { code: secretsPlugin.id("key-missing") };
			await assert.rejects(secrets.put({ thing: old.thing, value: OLD_VALUE }, context), locked);
			const opened = await secrets.unseal({ sealed }, context);
			assert.deepEqual([...opened], [1, 2, 3], "what the new Pi sealed opens with its key, no thing recording it");

			await apply(server, carried);
			assert.deepEqual((await selection(server)).primaryVault, carried, "the carried vault is the primary one");
			assert.equal((await selection(server)).activeMigration, null);
			await assert.rejects(secrets.get({ thing: old.thing, token: old.token }, context), {
				code: secretsPlugin.id("item-missing"),
			});
			assert.deepEqual(await roundTrip(server, Uint8Array.of(4, 5)), [4, 5], "new secrets are kept");

			await apply(server, carried);
			assert.deepEqual((await selection(server)).primaryVault, carried, "applying again changes nothing");
			assert.deepEqual(await roundTrip(server, Uint8Array.of(6)), [6]);
		});
	});

	it("keeps the restored vault and its values when its key is here", async () => {
		await withRestore(
			async ({ server, old, carried }) => {
				const before = await selection(server);
				assert.equal(before.primaryVault?.vault, old.vault);
				await apply(server, carried);
				assert.deepEqual(await selection(server), before, "the restored selection stays");
				const secrets = await server.host.get(Secrets, {}, context);
				const value = await withSecret(secrets, { thing: old.thing, token: old.token }, (b) => [...b], context);
				assert.deepEqual(value, [...OLD_VALUE], "the restored secret still opens");
			},
			// The old Pi's key copied beside the new data directory before the restored Pi starts.
			(oldDataDir, newDataDir, vault) => copyKey(oldDataDir, newDataDir, vault),
		);
	});

	it("refuses a record that is no vault (its schema), or a vault whose key is not here, the selection unchanged", async () => {
		await withRestore(async ({ server, carried }) => {
			const before = await selection(server);
			const { schema } = await vaultCarryOver(server);
			assert.notEqual(checkValue(schema, { vault: 1 }), undefined, "the backup plugin drops it: no apply sees it");
			const elsewhere = { ...(carried as { vault: string; fingerprint: string }), fingerprint: "a".repeat(64) };
			await assert.rejects(apply(server, elsewhere), { code: secretsPlugin.id("key-missing") });
			assert.deepEqual(await selection(server), before);
		});
	});
});

/** Copies vault `vault`'s file key from beside `from` to beside `to`. */
async function copyKey(from: string, to: string, vault: ThingId): Promise<void> {
	const target = fileVaultKeyPath(to, vault);
	await mkdir(join(target, ".."), { recursive: true, mode: 0o700 });
	await copyFile(fileVaultKeyPath(from, vault), target);
}
