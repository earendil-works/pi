// The vault's part of a restore's carry-over (`restore-carry-over.ts`) and the owner's recovery key
// (`vault-recovery.ts`), on p4's real server: a Pi's server store is backed up with a secret in it and restored into a
// new Pi's data directory, as the backup plugin's restore does:
// - the new Pi exports its vault selection, and a value it sealed before the restore opens on the restored Pi;
// - the restored Pi's own key missing (restored onto another machine), applying waits for the owner's choice:
//   - "I don't have it": the carried vault is adopted, the restored values, unreadable here, dropped (missing, so their
//     things ask to sign in again), new secrets kept; applying again changes nothing; finishing keeps its key;
//   - the recovery key the old Pi's Settings showed, typed: the restored vault is kept, the old secret opens, what the
//     new Pi sealed still opens and new secrets are kept; finishing removes the new Pi's key, unused now, and finishing
//     again changes nothing;
//   - a wrong recovery key is refused, nothing written, the carry-over still asking;
//   - two choices at once: the first is taken, the other refused while the typed key is written (still asking);
//   - a backup taken during a migration: the primary's key typed, the source's is asked for too (`partly`), its secret
//     still locked; both typed, every secret opens; without the source's, the restored vault is kept, its secret locked;
//   - the kept key gone again (its file only), the next pass asks again, and the typed key goes back into its folder;
// - the restored Pi's own key here (restored on the machine it ran on), applying keeps its vault and its values;
// - a record that is no vault, or a vault whose key is not here, is refused, the selection unchanged.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, realpath, rm, stat, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { it } from "node:test";
import { encodeSnapshot } from "@earendil-works/chord/sync";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type JsonValue,
	type P4Principal,
	type Reference,
	type ThingId,
	until,
} from "@earendil-works/p4/v1";
import { NotesKind } from "@earendil-works/p4/v1/notes";
import { FileSystemSyncRemote, NodeExecutionEnv, OneThing, ServerRuntime } from "@earendil-works/p4/v1/server";
import { RestoreCarryOvers } from "@earendil-works/p4/v1/server/backup";
import { owner, refused, type TestServer, testServer, thingsStore, within } from "@earendil-works/p4/v1/testing";
import { restoreServerStore } from "../../../test/server-restore.ts";
import { gateKeyRead } from "../../../test/vault-key.ts";
import { type Sealed, Secrets, withSecret } from "../contract.server.ts";
import { FileVaultKind, VaultRecovery } from "../contract.ts";
import { EncryptedValueStore } from "../encrypted-value-store.ts";
import { fileVaultKeyPath } from "../file-vault.ts";
import { secretsPlugin } from "../plugin.ts";
import { VaultMigration } from "../vault-migration.ts";

/** The vault carry-over's name. */
const VAULT = secretsPlugin.id("vault");

/** What a case gets: the restored Pi and what came before it. */
type Restored = {
	/** The restored Pi, on the new Pi's data directory. */
	readonly server: TestServer;
	/** The old Pi's thing and its secret's token, restored with its store. */
	readonly old: {
		readonly thing: ThingId;
		readonly token: string;
		readonly vault: ThingId;
		readonly dataDir: string;
		/** The recovery key the old Pi's Settings showed its owner. */
		readonly recoveryKey: string;
		/**
		 * Backed up during a migration (`midMigration`): the vault it switched to (the primary one then, the old secret
		 * left in `vault`, its source), a secret kept there after the switch, and its recovery key, shown then.
		 */
		readonly migrated?: { readonly vault: ThingId; readonly token: string; readonly recoveryKey: string };
	};
	/** The new Pi's exported vault record and a value it sealed, both from before the restore. */
	readonly carried: JsonValue;
	readonly sealed: Sealed;
};

/** The old Pi's secret. */
const OLD_VALUE = Uint8Array.of(41, 19, 12);

/**
 * Runs `test` on a restore: an old Pi keeps a secret and backs its server store up; a new Pi exports its vault record
 * and seals a value, stops, and its server store is replaced by the old Pi's (`beforeStart` runs then, on the old and
 * new data directories); then it starts again, restored. With `midMigration`, the old Pi switches to a second file vault
 * and keeps a second secret there before its backup.
 */
async function withRestore(
	test: (restored: Restored) => Promise<void>,
	beforeStart: (oldDataDir: string, newDataDir: string, vault: ThingId) => Promise<void> = async () => {},
	{ midMigration = false }: { readonly midMigration?: boolean } = {},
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
			const recoveryKey = await asOwner(oldPi, (recovery, ctx) => recovery.recoveryKey({}, ctx));
			const migrated = midMigration ? await switchVault(oldPi, thing) : undefined;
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
			await test({
				server,
				old: {
					thing,
					token,
					vault,
					dataDir: oldPi.dataDir,
					recoveryKey,
					...(migrated === undefined ? {} : { migrated }),
				},
				carried,
				sealed,
			});
		} finally {
			await fresh?.close(context);
			await oldPi.close(context);
		}
	} finally {
		await rm(root, { recursive: true, force: true });
	}
}

/**
 * Switches `server` to a second file vault, its migration not finished (the first vault its source), and keeps a secret
 * for `thing` there: the vault, the secret's token and the recovery key Settings shows then.
 */
async function switchVault(server: TestServer, thing: ThingId) {
	const migration = await server.host.get(VaultMigration, {}, context);
	const { person } = await owner(server, context);
	await migration.prepare({ kind: FileVaultKind.name, person, name: "Second vault", input: {} }, context);
	const { primaryVault } = await migration.switchVault({}, context);
	assert.ok(primaryVault !== null);
	const token = await (await server.host.get(Secrets, {}, context)).put({ thing, value: MIGRATED_VALUE }, context);
	const recoveryKey = await asOwner(server, (recovery, ctx) => recovery.recoveryKey({}, ctx));
	return { vault: primaryVault.vault, token, recoveryKey };
}

/** The secret kept after the switch, in the vault switched to. */
const MIGRATED_VALUE = Uint8Array.of(7, 7);

/** The vault's carry-over on `server`. */
async function vaultCarryOver(server: TestServer) {
	const carryOver = (await server.host.registry(RestoreCarryOvers, context)).value.get(VAULT)?.value;
	assert.ok(carryOver !== undefined);
	return carryOver;
}

/** Applies `record` as the vault's carry-over on `server`. */
async function apply(server: TestServer, record: JsonValue): Promise<void> {
	const carryOver = await vaultCarryOver(server);
	await server.host.root((ctx) => carryOver.apply(record, ctx), context);
}

/**
 * Finishes `record` as the vault's carry-over on `server`, as the backup does once every record applied: its checkpoint
 * taken, then its cleanup run, twice (a crash after the cleanup, before its checkpoint left the file, runs it again).
 */
async function finish(server: TestServer, record: JsonValue): Promise<void> {
	const carryOver = await vaultCarryOver(server);
	assert.ok(carryOver.finish !== undefined, "the vault's carry-over finishes");
	const { checkpoint, run } = carryOver.finish;
	await server.host.root(async (ctx) => {
		const taken = await checkpoint(record, ctx);
		await run(taken, ctx);
		await run(taken, ctx);
	}, context);
}

/** Runs `fn` with `server`'s `VaultRecovery` as its owner. */
async function asOwner<T>(
	server: TestServer,
	fn: (recovery: Reference<typeof VaultRecovery>, ctx: Ctx<P4Principal>) => Promise<T>,
): Promise<T> {
	const principal = await owner(server, context);
	return server.host.root(async (ctx) => fn(await ctx.get(VaultRecovery, {}), ctx), context, { principal });
}

/** Starts applying `record` on `server` and answers the apply (`done`) once it asks the owner. */
async function applyAsking(server: TestServer, record: JsonValue): Promise<{ readonly done: Promise<void> }> {
	const applying = apply(server, record);
	// Not awaited yet: the case awaits it once it chose; a rejection is still the case's.
	applying.catch(() => {});
	await asOwner(server, (recovery, ctx) => until(recovery.asking, (asking) => asking, within("the ask", ctx)));
	// Wrapped: an async function's answer would wait for the apply itself.
	return { done: applying };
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

it("adopts the new Pi's vault once the owner has no recovery key, dropping what it can't read", async () => {
	await withRestore(async ({ server, old, carried, sealed }) => {
		const secrets = await server.host.get(Secrets, {}, context);
		const locked = { code: secretsPlugin.id("key-missing") };
		await assert.rejects(secrets.put({ thing: old.thing, value: OLD_VALUE }, context), locked);
		const opened = await secrets.unseal({ sealed }, context);
		assert.deepEqual([...opened], [1, 2, 3], "what the new Pi sealed opens with its key, no thing recording it");

		const applying = await applyAsking(server, carried);
		assert.equal((await selection(server)).primaryVault?.vault, old.vault, "nothing adopted while it asks");
		await asOwner(server, (recovery, ctx) => recovery.withoutKey({}, ctx));
		await applying.done;
		assert.deepEqual((await selection(server)).primaryVault, carried, "the carried vault is the primary one");
		assert.equal((await selection(server)).activeMigration, null);
		await assert.rejects(secrets.get({ thing: old.thing, token: old.token }, context), {
			code: secretsPlugin.id("item-missing"),
		});
		assert.deepEqual(await roundTrip(server, Uint8Array.of(4, 5)), [4, 5], "new secrets are kept");

		await apply(server, carried);
		assert.deepEqual((await selection(server)).primaryVault, carried, "applying again changes nothing");
		await finish(server, carried);
		assert.deepEqual(await roundTrip(server, Uint8Array.of(6)), [6], "finishing keeps the adopted vault's key");
	});
});

it("keeps the restored vault with the recovery key the old Pi showed, and removes the new Pi's key once done", async () => {
	await withRestore(async ({ server, old, carried, sealed }) => {
		const newVault = (carried as { vault: ThingId }).vault;
		const applying = await applyAsking(server, carried);
		await asOwner(server, (recovery, ctx) => recovery.restoreKey({ key: old.recoveryKey }, ctx));
		await applying.done;
		assert.equal((await selection(server)).primaryVault?.vault, old.vault, "the restored vault is kept");
		const secrets = await server.host.get(Secrets, {}, context);
		const value = await withSecret(secrets, { thing: old.thing, token: old.token }, (b) => [...b], context);
		assert.deepEqual(value, [...OLD_VALUE], "the old secret opens");
		assert.deepEqual([...(await secrets.unseal({ sealed }, context))], [1, 2, 3], "carried records still open");
		assert.deepEqual(await roundTrip(server, Uint8Array.of(4, 5)), [4, 5], "new secrets are kept, in the old vault");
		// Windows keeps the key private through the profile's access list: Node reads fixed modes there.
		if (process.platform !== "win32") {
			const { mode } = await stat(fileVaultKeyPath(server.dataDir, old.vault));
			assert.equal(mode & 0o777, 0o600, "written private");
		}
		assert.equal(
			await asOwner(server, (recovery, ctx) => recovery.recoveryKey({}, ctx)),
			old.recoveryKey,
			"Settings shows the same recovery key",
		);

		await finish(server, carried);
		assert.equal(existsSync(fileVaultKeyPath(server.dataDir, newVault)), false, "the new Pi's key is removed");
		assert.deepEqual(await roundTrip(server, Uint8Array.of(6)), [6]);
	});
});

it("refuses a wrong recovery key, writing nothing, and keeps asking", async () => {
	await withRestore(async ({ server, old, carried }) => {
		const applying = await applyAsking(server, carried);
		const wrong = { code: secretsPlugin.id("recovery-key-wrong") };
		const other = old.recoveryKey.startsWith("A") ? `B${old.recoveryKey.slice(1)}` : `A${old.recoveryKey.slice(1)}`;
		await assert.rejects(
			asOwner(server, (recovery, ctx) => recovery.restoreKey({ key: other }, ctx)),
			wrong,
		);
		await assert.rejects(
			asOwner(server, (recovery, ctx) => recovery.restoreKey({ key: "not a key" }, ctx)),
			wrong,
		);
		assert.equal(existsSync(join(fileVaultKeyPath(server.dataDir, old.vault), "..")), false, "nothing written");
		assert.equal(await asOwner(server, async (recovery) => recovery.asking.value), true, "still asking");
		await asOwner(server, (recovery, ctx) => recovery.withoutKey({}, ctx));
		await applying.done;
	});
});

it("takes the first of two choices at once: the other is refused while the typed key is written", async (t) => {
	await withRestore(async ({ server, old, carried }) => {
		const applying = await applyAsking(server, carried);
		const writing = Promise.withResolvers<void>();
		const resume = Promise.withResolvers<void>();
		// The key file's open, the first since the ask: the typed key's write (the server's plugins are built, so the file
		// vault's own functions can't be stood in for).
		gateKeyRead(t, async () => {
			writing.resolve();
			await resume.promise;
		});
		const typed = asOwner(server, (recovery, ctx) => recovery.restoreKey({ key: old.recoveryKey }, ctx));
		await writing.promise;
		const notAsked = { code: secretsPlugin.id("not-asked") };
		await assert.rejects(
			asOwner(server, (recovery, ctx) => recovery.withoutKey({}, ctx)),
			notAsked,
		);
		await assert.rejects(
			asOwner(server, (recovery, ctx) => recovery.restoreKey({ key: old.recoveryKey }, ctx)),
			notAsked,
		);
		assert.equal(
			await asOwner(server, async (recovery) => recovery.asking.value),
			true,
			"still asking while it is written: the form stays",
		);
		resume.resolve();
		await typed;
		await applying.done;
		assert.equal((await selection(server)).primaryVault?.vault, old.vault, "the restored vault is kept");
	});
});

it("asks again at the next pass once the kept key is gone, and takes it back into the folder left", async () => {
	await withRestore(async ({ server, old, carried }) => {
		const first = await applyAsking(server, carried);
		await asOwner(server, (recovery, ctx) => recovery.restoreKey({ key: old.recoveryKey }, ctx));
		await first.done;
		const path = fileVaultKeyPath(server.dataDir, old.vault);
		await unlink(path);
		assert.equal(existsSync(dirname(path)), true, "its folder stays");
		const again = await applyAsking(server, carried);
		await asOwner(server, (recovery, ctx) => recovery.restoreKey({ key: old.recoveryKey }, ctx));
		await again.done;
		assert.equal((await selection(server)).primaryVault?.vault, old.vault, "the restored vault is kept");
		const secrets = await server.host.get(Secrets, {}, context);
		const value = await withSecret(secrets, { thing: old.thing, token: old.token }, (b) => [...b], context);
		assert.deepEqual(value, [...OLD_VALUE], "the old secret opens");
	});
});

it("asks for both keys of a backup taken during a migration, and keeps every secret once both are typed", async () => {
	await withRestore(
		async ({ server, old, carried }) => {
			const migrated = old.migrated;
			assert.ok(migrated !== undefined);
			const secrets = await server.host.get(Secrets, {}, context);
			const read = (token: string) =>
				withSecret(secrets, { thing: old.thing, token }, (bytes) => [...bytes], context);
			const applying = await applyAsking(server, carried);
			await asOwner(server, (recovery, ctx) => recovery.restoreKey({ key: migrated.recoveryKey }, ctx));
			const state = await asOwner(server, async (recovery) => ({
				asking: recovery.asking.value,
				partly: recovery.partly.value,
			}));
			assert.deepEqual(state, { asking: true, partly: true }, "the source's key is asked for too, not done");
			assert.deepEqual(await read(migrated.token), [...MIGRATED_VALUE], "the switched-to vault's secret opens");
			await assert.rejects(read(old.token), { code: secretsPlugin.id("key-missing") }, "the source's stays locked");
			await asOwner(server, (recovery, ctx) => recovery.restoreKey({ key: old.recoveryKey }, ctx));
			await applying.done;
			assert.equal((await selection(server)).primaryVault?.vault, migrated.vault, "the restored selection is kept");
			assert.deepEqual(await read(old.token), [...OLD_VALUE], "the source's secret opens");
			assert.deepEqual(await read(migrated.token), [...MIGRATED_VALUE]);
		},
		undefined,
		{ midMigration: true },
	);
});

it("keeps the restored vault without the source's key of a backup taken during a migration, its secrets locked", async () => {
	await withRestore(
		async ({ server, old, carried }) => {
			const migrated = old.migrated;
			assert.ok(migrated !== undefined);
			const applying = await applyAsking(server, carried);
			await asOwner(server, (recovery, ctx) => recovery.restoreKey({ key: migrated.recoveryKey }, ctx));
			await asOwner(server, (recovery, ctx) => recovery.withoutKey({}, ctx));
			await applying.done;
			assert.equal((await selection(server)).primaryVault?.vault, migrated.vault, "kept, not adopted");
			const secrets = await server.host.get(Secrets, {}, context);
			await assert.rejects(
				withSecret(secrets, { thing: old.thing, token: old.token }, () => null, context),
				{
					code: secretsPlugin.id("key-missing"),
				},
			);
			const value = await withSecret(secrets, { thing: old.thing, token: migrated.token }, (b) => [...b], context);
			assert.deepEqual(value, [...MIGRATED_VALUE]);
		},
		undefined,
		{ midMigration: true },
	);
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

/** Copies vault `vault`'s file key from beside `from` to beside `to`. */
async function copyKey(from: string, to: string, vault: ThingId): Promise<void> {
	const target = fileVaultKeyPath(to, vault);
	await mkdir(join(target, ".."), { recursive: true, mode: 0o700 });
	await copyFile(fileVaultKeyPath(from, vault), target);
}

it("refuses a record that is no vault, or a vault whose key is not here, the selection unchanged", async () => {
	await withRestore(async ({ server, carried }) => {
		const before = await selection(server);
		await refused(apply(server, { vault: 1 }), "invalid");
		const elsewhere = { ...(carried as { vault: string; fingerprint: string }), fingerprint: "a".repeat(64) };
		await assert.rejects(apply(server, elsewhere), { code: secretsPlugin.id("key-missing") });
		assert.deepEqual(await selection(server), before);
	});
});
