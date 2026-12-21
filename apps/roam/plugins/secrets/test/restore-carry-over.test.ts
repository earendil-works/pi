// The vault's part of a restore's carry-over (`restore-carry-over.ts`), on Pi Roam's real server (`restored-pi.ts`): a
// Pi's server store is backed up with a secret in it and restored into a new Pi's data directory. Nothing asks after
// the restart: the old key was decided at the restore.
// - the new Pi exports its vault selection, and a value it sealed before the restore opens on the restored Pi;
// - the old key not here (no recovery key typed at the restore): the carried vault is adopted, the restored values
//   dropped (missing, so their things ask to sign in again), new secrets kept; applying again changes nothing;
//   finishing keeps its key;
// - a key file of the restored vault left by another restore, this one given no key: the old values are dropped and
//   the file removed (a file's presence is no decision), the file first, so a removal that failed is tried again;
// - a decision another attempt left (a keyless retry of the same backup) is no decision of this one: its key file goes
//   with the old values, the decision at the end;
// - a restore given the key that finds it gone: the record fails (it stays for the next pass), the old values kept;
// - the old key written at the restore (`stageRecoveryKey`): the restored vault is kept, the old secret opens, what
//   the new Pi sealed still opens, new secrets go into it; finishing removes the new Pi's key, unused now, and finishing
//   again changes nothing;
// - a backup taken during a migration, the switched-to vault's key written: the source's values are dropped and the
//   migration ended, as its key is not here; with the source's key here too, both are kept;
// - a record that is no vault fails the carry-over's schema (the backup plugin drops it); a vault whose key is not
//   here is refused, the selection unchanged.
//
// Two backups for the file's cases (`backUp`: the old Pi's, one of them taken during a migration), which they only read;
// each case restores one into a new Pi of its own and changes only that Pi (its vault selection, its key files).

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, rename, rm, stat, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { after, before, it } from "node:test";
import { checkValue, BACKGROUND_CONTEXT as context, type JsonValue, type ThingId } from "@earendil-works/pi-roam/v1";
import { Secrets } from "../contract.server.ts";
import { fileVaultKeyPath } from "../file-vault.ts";
import { secretsPlugin } from "../plugin.ts";
import { STAGED_KEY_FILE } from "../staged-recovery-key.ts";
import {
	apply,
	type Backup,
	backUp,
	copyKey,
	finish,
	MIGRATED_VALUE,
	OLD_VALUE,
	read,
	roundTrip,
	selection,
	stageKey,
	vaultCarryOver,
	withRestore,
} from "./restored-pi.ts";

/** The old Pi's backup, and one taken during a migration (the second vault switched to). */
let backup: Backup;
let midMigration: Backup;

before(async () => {
	[backup, midMigration] = await Promise.all([backUp(), backUp({ midMigration: true })]);
});

after(async () => {
	await Promise.all([backup?.close(), midMigration?.close()]);
});

/** The vault the carried record names, as a vault selection names it (the record holds its restore attempt too). */
function vaultOf(carried: JsonValue): { readonly vault: string; readonly fingerprint: string } {
	const { vault, fingerprint } = carried as { vault: string; fingerprint: string };
	return { vault, fingerprint };
}

it("adopts the new Pi's vault when the old key is not here, dropping what it can't read", async () => {
	await withRestore(backup, async ({ server, old, carried, sealed }) => {
		const secrets = await server.host.get(Secrets, {}, context);
		await assert.rejects(secrets.put({ thing: old.thing, value: OLD_VALUE }, context), {
			code: secretsPlugin.id("key-missing"),
		});
		const opened = await secrets.unseal({ sealed }, context);
		assert.deepEqual([...opened], [1, 2, 3], "what the new Pi sealed opens with its key, no thing recording it");

		await apply(server, carried);
		assert.deepEqual(
			(await selection(server)).primaryVault,
			vaultOf(carried),
			"the carried vault is the primary one",
		);
		assert.equal((await selection(server)).activeMigration, null);
		await assert.rejects(secrets.get({ thing: old.thing, token: old.token }, context), {
			code: secretsPlugin.id("item-missing"),
		});
		assert.deepEqual(await roundTrip(server, Uint8Array.of(4, 5)), [4, 5], "new secrets are kept");

		await apply(server, carried);
		assert.deepEqual((await selection(server)).primaryVault, vaultOf(carried), "applying again changes nothing");
		await finish(server, carried);
		assert.deepEqual(await roundTrip(server, Uint8Array.of(6)), [6], "finishing keeps the adopted vault's key");
	});
});

it("keeps the restored vault with the key written at the restore, and removes the new Pi's key once done", async () => {
	await withRestore(
		backup,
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
		backup,
		async ({ server, old, carried }) => {
			await apply(server, carried);
			assert.deepEqual((await selection(server)).primaryVault, vaultOf(carried), "the carried vault is adopted");
			await assert.rejects(read(server, old.thing, old.token), { code: secretsPlugin.id("item-missing") });
			assert.equal(existsSync(fileVaultKeyPath(server.dataDir, old.vault)), false, "the stale key file goes");
		},
		{
			// A key file of the restored vault left here (a restore cut off after writing it): no decision of this one.
			beforeStart: (old, newDataDir) => copyKey(old.dataDir, newDataDir, old.vault),
		},
	);
});

it("keeps the old values when a restore given the key finds it gone, failing the record for the next pass", async () => {
	await withRestore(
		backup,
		async ({ server, old, carried }) => {
			const before = await selection(server);
			await assert.rejects(apply(server, carried), { code: secretsPlugin.id("key-missing") });
			assert.deepEqual(await selection(server), before, "nothing adopted");
			await assert.rejects(read(server, old.thing, old.token), { code: secretsPlugin.id("key-missing") }, "kept");
		},
		{
			stage: (newPi, staged, old) => stageKey(newPi, staged, old.recoveryKey),
			// The key written at the restore gone before the restored Pi starts.
			beforeStart: (old, newDataDir) => rm(fileVaultKeyPath(newDataDir, old.vault)),
		},
	);
});

it("takes no decision another restore left: its key file and its decision go, the old values with them", async () => {
	await withRestore(
		backup,
		async ({ server, old, carried }) => {
			await apply(server, carried);
			assert.deepEqual((await selection(server)).primaryVault, vaultOf(carried), "the carried vault is adopted");
			assert.equal(existsSync(fileVaultKeyPath(server.dataDir, old.vault)), false, "the stale key file goes");
			await finish(server, carried);
			assert.equal(existsSync(join(server.dataDir, STAGED_KEY_FILE)), false, "the stale decision goes at the end");
		},
		{
			beforeStart: async (old, newDataDir) => {
				await copyKey(old.dataDir, newDataDir, old.vault);
				// A decision for the same vault an earlier attempt of this restore left (cut off after staging it).
				const file = await readFile(fileVaultKeyPath(old.dataDir, old.vault));
				const fingerprint = createHash("sha256").update(file.subarray(5)).digest("hex");
				const decision = { vault: old.vault, fingerprint, attempt: "an-earlier-attempt" };
				await writeFile(join(newDataDir, STAGED_KEY_FILE), JSON.stringify(decision));
			},
		},
	);
});

it("removes a stale key file before adopting, so a removal that failed is tried again", async () => {
	await withRestore(
		backup,
		async ({ server, old, carried }) => {
			const folder = dirname(fileVaultKeyPath(server.dataDir, old.vault));
			// The folder swapped for a link: the removal is refused.
			await rename(folder, `${folder}.saved`);
			// Windows: a junction, as a folder link needs no privilege there.
			await symlink(`${folder}.saved`, folder, process.platform === "win32" ? "junction" : "dir");
			await assert.rejects(apply(server, carried), { code: secretsPlugin.id("access-denied") });
			assert.equal((await selection(server)).primaryVault?.vault, old.vault, "not adopted yet");
			await rm(folder);
			await rename(`${folder}.saved`, folder);
			await apply(server, carried);
			assert.deepEqual((await selection(server)).primaryVault, vaultOf(carried), "adopted at the next pass");
			assert.equal(existsSync(folder), false, "the stale key file went");
		},
		{ beforeStart: (old, newDataDir) => copyKey(old.dataDir, newDataDir, old.vault) },
	);
});

it("drops a migration source's values when its key is not here, keeping the switched-to vault's", async () => {
	await withRestore(
		midMigration,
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
		{ stage: (newPi, staged, old) => stageKey(newPi, staged, old.migrated!.recoveryKey) },
	);
});

it("keeps a migration source's values when its key is here too", async () => {
	await withRestore(
		midMigration,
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
			stage: (newPi, staged, old) => stageKey(newPi, staged, old.migrated!.recoveryKey),
			// The source's key copied over by hand: it can't be typed at the restore, only one key is.
			beforeStart: (old, newDataDir) => copyKey(old.dataDir, newDataDir, old.vault),
		},
	);
});

it("refuses a record that is no vault (its schema), or a vault whose key is not here, the selection unchanged", async () => {
	await withRestore(backup, async ({ server, carried }) => {
		const before = await selection(server);
		const { schema } = await vaultCarryOver(server);
		assert.notEqual(checkValue(schema, { vault: 1 }), undefined, "the backup plugin drops it: no apply sees it");
		const elsewhere = { ...(carried as { vault: string; fingerprint: string }), fingerprint: "a".repeat(64) };
		await assert.rejects(apply(server, elsewhere), { code: secretsPlugin.id("key-missing") });
		assert.deepEqual(await selection(server), before);
	});
});
