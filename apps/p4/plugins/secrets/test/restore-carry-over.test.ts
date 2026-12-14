// The vault's part of a restore's carry-over (`restore-carry-over.ts`), on p4's real server (`restored-pi.ts`): a Pi's
// server store is backed up with a secret in it and restored into a new Pi's data directory. Nothing asks after the
// restart: the old key was decided at the restore.
// - the new Pi exports its vault selection, and a value it sealed before the restore opens on the restored Pi;
// - the old key not here (no recovery key typed at the restore): the carried vault is adopted, the restored values
//   dropped (missing, so their things ask to sign in again), new secrets kept; applying again changes nothing;
//   finishing keeps its key;
// - a key file of the restored vault left by another restore, this one given no key: the old values are dropped and
//   the file removed (a file's presence is no decision);
// - the old key written at the restore (`stageRecoveryKey`): the restored vault is kept, the old secret opens, what
//   the new Pi sealed still opens, new secrets go into it; finishing removes the new Pi's key, unused now, and finishing
//   again changes nothing;
// - a backup taken during a migration, the switched-to vault's key written: the source's values are dropped and the
//   migration ended, as its key is not here; with the source's key here too, both are kept;
// - a record that is no vault, or a vault whose key is not here, is refused, the selection unchanged.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { stat } from "node:fs/promises";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, type ThingId } from "@earendil-works/p4/v1";
import { refused } from "@earendil-works/p4/v1/testing";
import { Secrets } from "../contract.server.ts";
import { fileVaultKeyPath } from "../file-vault.ts";
import { secretsPlugin } from "../plugin.ts";
import {
	apply,
	copyKey,
	finish,
	MIGRATED_VALUE,
	OLD_VALUE,
	read,
	roundTrip,
	selection,
	stageKey,
	withRestore,
} from "./restored-pi.ts";

it("adopts the new Pi's vault when the old key is not here, dropping what it can't read", async () => {
	await withRestore(async ({ server, old, carried, sealed }) => {
		const secrets = await server.host.get(Secrets, {}, context);
		await assert.rejects(secrets.put({ thing: old.thing, value: OLD_VALUE }, context), {
			code: secretsPlugin.id("key-missing"),
		});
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
		await finish(server, carried);
		assert.deepEqual(await roundTrip(server, Uint8Array.of(6)), [6], "finishing keeps the adopted vault's key");
	});
});

it("keeps the restored vault with the key written at the restore, and removes the new Pi's key once done", async () => {
	await withRestore(
		async ({ server, old, carried, sealed }) => {
			const newVault = (carried as { vault: ThingId }).vault;
			const before = await selection(server);
			await apply(server, carried);
			assert.deepEqual(await selection(server), before, "the restored selection stays");
			assert.deepEqual(await read(server, old.thing, old.token), [...OLD_VALUE], "the old secret opens");
			const secrets = await server.host.get(Secrets, {}, context);
			assert.deepEqual([...(await secrets.unseal({ sealed }, context))], [1, 2, 3], "carried records still open");
			assert.deepEqual(await roundTrip(server, Uint8Array.of(4, 5)), [4, 5], "new secrets go into the old vault");
			// Windows keeps the key private through the profile's access list: Node reads fixed modes there.
			if (process.platform !== "win32") {
				const { mode } = await stat(fileVaultKeyPath(server.dataDir, old.vault));
				assert.equal(mode & 0o777, 0o600, "written private");
			}

			await finish(server, carried);
			assert.equal(existsSync(fileVaultKeyPath(server.dataDir, newVault)), false, "the new Pi's key is removed");
			assert.deepEqual(await roundTrip(server, Uint8Array.of(6)), [6]);
		},
		{ stage: (newPi, staged, old) => stageKey(newPi, staged, old.recoveryKey) },
	);
});

it("drops the old values of a restore given no key, and removes a key file another restore left", async () => {
	await withRestore(
		async ({ server, old, carried }) => {
			await apply(server, carried);
			assert.deepEqual((await selection(server)).primaryVault, carried, "the carried vault is adopted");
			await assert.rejects(read(server, old.thing, old.token), { code: secretsPlugin.id("item-missing") });
			assert.equal(existsSync(fileVaultKeyPath(server.dataDir, old.vault)), false, "the stale key file goes");
		},
		{
			// A key file of the restored vault left here (a restore cut off after writing it): no decision of this one.
			beforeStart: (old, newDataDir) => copyKey(old.dataDir, newDataDir, old.vault),
		},
	);
});

it("drops a migration source's values when its key is not here, keeping the switched-to vault's", async () => {
	await withRestore(
		async ({ server, old, carried }) => {
			const migrated = old.migrated;
			assert.ok(migrated !== undefined);
			await apply(server, carried);
			const after = await selection(server);
			assert.equal(after.primaryVault?.vault, migrated.vault, "the restored selection is kept");
			assert.equal(after.activeMigration, null, "the migration ended");
			assert.deepEqual(await read(server, old.thing, migrated.token), [...MIGRATED_VALUE]);
			await assert.rejects(read(server, old.thing, old.token), { code: secretsPlugin.id("item-missing") });
		},
		{ midMigration: true, stage: (newPi, staged, old) => stageKey(newPi, staged, old.migrated!.recoveryKey) },
	);
});

it("keeps a migration source's values when its key is here too", async () => {
	await withRestore(
		async ({ server, old, carried }) => {
			const migrated = old.migrated;
			assert.ok(migrated !== undefined);
			const before = await selection(server);
			await apply(server, carried);
			assert.deepEqual(await selection(server), before, "the migration goes on");
			assert.deepEqual(await read(server, old.thing, migrated.token), [...MIGRATED_VALUE]);
			assert.deepEqual(await read(server, old.thing, old.token), [...OLD_VALUE]);
		},
		{
			midMigration: true,
			stage: (newPi, staged, old) => stageKey(newPi, staged, old.migrated!.recoveryKey),
			// The source's key copied over by hand: it can't be typed at the restore, only one key is.
			beforeStart: (old, newDataDir) => copyKey(old.dataDir, newDataDir, old.vault),
		},
	);
});

it("refuses a record that is no vault, or a vault whose key is not here, the selection unchanged", async () => {
	await withRestore(async ({ server, carried }) => {
		const before = await selection(server);
		await refused(apply(server, { vault: 1 }), "invalid");
		const elsewhere = { ...(carried as { vault: string; fingerprint: string }), fingerprint: "a".repeat(64) };
		await assert.rejects(apply(server, elsewhere), { code: secretsPlugin.id("key-missing") });
		assert.deepEqual(await selection(server), before);
	});
});
