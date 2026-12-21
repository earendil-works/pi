// The secrets plugin's tests' restore, on Pi Roam's real servers: an old Pi keeps a secret (and, during a migration, a
// second one in the vault it switched to) and backs its server store up (`backUp`, one per file's kind of backup: the
// cases only read it); per case a new Pi of its own exports its vault record, seals a value, and is handed the backup's
// server store in a staging folder of the case's, as the backup plugin's restore pulls it (`stage`: where the owner's
// recovery key is checked and written, `Secrets.stageRecoveryKey`; `withStaged` ends there); then (`withRestore`) it
// stops, its server store is replaced by the old Pi's (with the staged decision on the key), and it starts again,
// restored. With the helpers its cases share.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { encodeSnapshot } from "@earendil-works/chord/sync";
import {
	BACKGROUND_CONTEXT as context,
	type JsonValue,
	type Reference,
	type ThingId,
	until,
} from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { FileSystemSyncRemote, NodeExecutionEnv, OneThing, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { RestoreCarryOvers } from "@earendil-works/pi-roam/v1/server/backup";
import { owner, type TestServer, testServer, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { restoreServerStore } from "../../../test/server-restore.ts";
import { type Sealed, Secrets, withSecret } from "../contract.server.ts";
import { FileVaultKind, VaultRecovery } from "../contract.ts";
import { EncryptedValueStore } from "../encrypted-value-store.ts";
import { fileVaultKeyPath } from "../file-vault.ts";
import { secretsPlugin } from "../plugin.ts";
import { STAGED_KEY_FILE } from "../staged-recovery-key.ts";
import { VaultMigration } from "../vault-migration.ts";

/** The vault carry-over's name. */
export const VAULT = secretsPlugin.id("vault");

/** The old Pi's secret. */
export const OLD_VALUE = Uint8Array.of(41, 19, 12);

/** The secret kept after a migration's switch, in the vault switched to. */
export const MIGRATED_VALUE = Uint8Array.of(7, 7);

/** The old Pi: its thing and its secret's token, its vault, its data directory and the recovery key it showed. */
export type OldPi = {
	readonly thing: ThingId;
	readonly token: string;
	readonly vault: ThingId;
	readonly dataDir: string;
	readonly recoveryKey: string;
	/**
	 * Backed up during a migration (`midMigration`): the vault it switched to (the primary one then, the old secret left
	 * in `vault`, its source), a secret kept there after the switch, and its recovery key, shown then.
	 */
	readonly migrated?: { readonly vault: ThingId; readonly token: string; readonly recoveryKey: string };
};

/** What a case gets: the restored Pi and what came before it. */
export type Restored = {
	/** The restored Pi, on the new Pi's data directory. */
	readonly server: TestServer;
	readonly old: OldPi;
	/** The new Pi's exported vault record and a value it sealed, both from before the restore. */
	readonly carried: JsonValue;
	readonly sealed: Sealed;
};

/** The old Pi's backup a file's cases share (`backUp`): the old Pi and the sync remote holding its server store. */
export type Backup = {
	readonly old: OldPi;
	/** Removes the backup: stops the old Pi, removes the remote. */
	close(): Promise<void>;
	/** A scratch folder of the backup's: each case's staging folder is made in it. */
	readonly root: string;
	readonly remote: FileSystemSyncRemote;
	readonly env: NodeExecutionEnv;
};

/** How a restore is set up (see `withRestore`). */
export type RestoreOptions = {
	/** Runs on the new Pi, still the new one, with the backup's server store staged in `staged`. */
	readonly stage?: (newPi: TestServer, staged: string, old: OldPi) => Promise<unknown>;
	/** Runs before the restored Pi starts, on the old and new data directories. */
	readonly beforeStart?: (old: OldPi, newDataDir: string) => Promise<void>;
};

/**
 * Starts the old Pi, keeps its secret (`midMigration`: switches to a second file vault and keeps a second secret there)
 * and backs its server store up. The cases using it only read it: each restores it into a new Pi of its own.
 */
export async function backUp({ midMigration = false }: { readonly midMigration?: boolean } = {}): Promise<Backup> {
	// Leave room for the servers' Unix sockets on macOS.
	const root = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-c-")));
	let oldPi: TestServer | undefined;
	try {
		const folder = join(root, "backup");
		await mkdir(folder, { mode: 0o700 });
		const env = new NodeExecutionEnv({ cwd: root });
		const remote = new FileSystemSyncRemote(env, folder);
		oldPi = await testServer({}, context);
		const things = await thingsStore(oldPi.host, context);
		const by = { kind: "plugin", plugin: secretsPlugin.name } as const;
		const thing = await things.make(
			{ kind: DocumentKind.name, workspace: things.pi, name: "Old", input: {}, by },
			context,
		);
		const one = await oldPi.host.get(OneThing, { kind: FileVaultKind.name }, context);
		const vault = await until(one.thing, (value) => value !== "", within("the old Pi's vault", context));
		const token = await (await oldPi.host.get(Secrets, {}, context)).put({ thing, value: OLD_VALUE }, context);
		const recoveryKey = await recoveryKeyOf(oldPi);
		const migrated = midMigration ? await switchVault(oldPi, thing) : undefined;
		const old: OldPi = {
			thing,
			token,
			vault,
			dataDir: oldPi.dataDir,
			recoveryKey,
			...(migrated === undefined ? {} : { migrated }),
		};
		const { store } = (await oldPi.host.registry(ServerRuntime, context)).value;
		const snapshot = encodeSnapshot(store.export(context));
		await remote.putBatch("server-device", 0, store.lastSeq, "device", snapshot, context, { archive: true });
		const started = oldPi;
		return {
			old,
			root,
			remote,
			env,
			close: async () => {
				try {
					await started.close(context);
				} finally {
					await rm(root, { recursive: true, force: true });
				}
			},
		};
	} catch (error) {
		try {
			await oldPi?.close(context);
		} finally {
			await rm(root, { recursive: true, force: true });
		}
		throw error;
	}
}

/**
 * A new Pi of the case's own, before the restore: its vault record exported (this restore's attempt) and a value
 * sealed; with `stage`, the backup's server store staged in `staged` and `stage` run on it.
 */
async function newPiStaged(
	backup: Backup,
	staged: string,
	stage: RestoreOptions["stage"],
): Promise<{ readonly newPi: TestServer; readonly carried: JsonValue; readonly sealed: Sealed }> {
	const newPi = await testServer({}, context);
	try {
		const seeded = await newPi.host.get(OneThing, { kind: FileVaultKind.name }, context);
		await until(seeded.thing, (value) => value !== "", within("the new Pi's vault", context));
		const carryOver = await vaultCarryOver(newPi);
		const { carried, sealed } = await newPi.host.root(async (ctx) => {
			const secrets = await ctx.get(Secrets, {});
			return {
				carried: await carryOver.exported(ctx),
				sealed: await secrets.seal({ value: Uint8Array.of(1, 2, 3) }, ctx),
			};
		}, context);
		if (stage !== undefined) {
			await restoreServerStore(staged, backup.remote, backup.env, "server-device", context);
			await stage(newPi, staged, backup.old);
		}
		assert.ok(carried !== null && carried !== undefined);
		// The vault's own record: JSON of its schema, as the backup carries it.
		return { newPi, carried: carried as JsonValue, sealed };
	} catch (error) {
		await newPi.close(context);
		throw error;
	}
}

/** Runs `stage` on a new Pi of its own with `backup`'s server store staged, the new Pi still the new one. */
export async function withStaged(backup: Backup, stage: NonNullable<RestoreOptions["stage"]>): Promise<void> {
	const staged = await mkdtemp(join(backup.root, "staged-"));
	try {
		const { newPi } = await newPiStaged(backup, staged, stage);
		await newPi.close(context);
	} finally {
		await rm(staged, { recursive: true, force: true });
	}
}

/** Runs `test` on `backup` restored into a new Pi of its own, as `options` say (see the file's head). */
export async function withRestore(
	backup: Backup,
	test: (restored: Restored) => Promise<void>,
	{ stage, beforeStart }: RestoreOptions = {},
): Promise<void> {
	const staged = await mkdtemp(join(backup.root, "staged-"));
	try {
		const { newPi, carried, sealed } = await newPiStaged(backup, staged, stage);
		let fresh = newPi;
		try {
			await newPi.stop(context);
			await rm(join(newPi.dataDir, "server"), { recursive: true, force: true });
			await restoreServerStore(newPi.dataDir, backup.remote, backup.env, "server-device", context);
			// The restore's decision on the key moves into the data directory with the stores, as the base's start does.
			if (existsSync(join(staged, STAGED_KEY_FILE))) {
				await copyFile(join(staged, STAGED_KEY_FILE), join(newPi.dataDir, STAGED_KEY_FILE));
			}
			await beforeStart?.(backup.old, newPi.dataDir);
			fresh = await newPi.restart(context);
			await test({ server: fresh, old: backup.old, carried, sealed });
		} finally {
			await fresh.close(context);
		}
	} finally {
		await rm(staged, { recursive: true, force: true });
	}
}

/** The recovery key `server`'s Settings shows its owner. */
export async function recoveryKeyOf(server: TestServer): Promise<string> {
	const principal = await owner(server, context);
	return server.host.root(async (ctx) => (await ctx.get(VaultRecovery, {})).recoveryKey({}, ctx), context, {
		principal,
	});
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
	return { vault: primaryVault.vault, token, recoveryKey: await recoveryKeyOf(server) };
}

/**
 * Checks and writes recovery key `key` for the restore staged in `staged`, as `server`'s restore does; the vault whose
 * key file it wrote.
 */
export async function stageKey(server: TestServer, staged: string, key: string): Promise<ThingId | null> {
	return server.host.root(async (ctx) => (await ctx.get(Secrets, {})).stageRecoveryKey({ staged, key }, ctx), context);
}

/** Removes the key file a restore wrote for `vault`, as `server`'s restore does when it fails before its mark. */
export async function unstageKey(server: TestServer, vault: ThingId): Promise<void> {
	await server.host.root(async (ctx) => (await ctx.get(Secrets, {})).unstageRecoveryKey({ vault }, ctx), context);
}

/** The vault's carry-over on `server`. */
export async function vaultCarryOver(server: TestServer) {
	const carryOver = (await server.host.registry(RestoreCarryOvers, context)).value.get(VAULT)?.value;
	assert.ok(carryOver !== undefined, "the secrets plugin contributes the vault's carry-over");
	return carryOver;
}

/** Applies `record` as the vault's carry-over on `server`. */
export async function apply(server: TestServer, record: JsonValue): Promise<void> {
	const carryOver = await vaultCarryOver(server);
	await server.host.root((ctx) => carryOver.apply(record, ctx), context);
}

/**
 * Finishes `record` as the vault's carry-over on `server`, as the backup does once every record applied: its checkpoint
 * taken, then its cleanup run, twice (a crash after the cleanup, before its checkpoint left the file, runs it again).
 */
export async function finish(server: TestServer, record: JsonValue): Promise<void> {
	const carryOver = await vaultCarryOver(server);
	assert.ok(carryOver.finish !== undefined, "the vault's carry-over finishes");
	const { checkpoint, run } = carryOver.finish;
	await server.host.root(async (ctx) => {
		const taken = await checkpoint(record, ctx);
		await run(taken, ctx);
		await run(taken, ctx);
	}, context);
}

/** `server`'s vault selection. */
export async function selection(server: TestServer) {
	return (await server.host.get(EncryptedValueStore, {}, context)).vaultSelection({}, context);
}

/** `server`'s secret `token` of `thing`, read; refused as Secrets refuses it. */
export async function read(server: TestServer, thing: ThingId, token: string): Promise<number[]> {
	const secrets: Reference<typeof Secrets> = await server.host.get(Secrets, {}, context);
	return withSecret(secrets, { thing, token }, (bytes) => [...bytes], context);
}

/** Stores `value` for a new thing on `server` and reads it back. */
export async function roundTrip(server: TestServer, value: Uint8Array): Promise<number[]> {
	const things = await thingsStore(server.host, context);
	const by = { kind: "plugin", plugin: secretsPlugin.name } as const;
	const thing = await things.make(
		{ kind: DocumentKind.name, workspace: things.pi, name: "New", input: {}, by },
		context,
	);
	const token = await (await server.host.get(Secrets, {}, context)).put({ thing, value }, context);
	return read(server, thing, token);
}

/** Copies vault `vault`'s file key from beside `from` to beside `to`. */
export async function copyKey(from: string, to: string, vault: ThingId): Promise<void> {
	const target = fileVaultKeyPath(to, vault);
	await mkdir(join(target, ".."), { recursive: true, mode: 0o700 });
	await copyFile(fileVaultKeyPath(from, vault), target);
}
