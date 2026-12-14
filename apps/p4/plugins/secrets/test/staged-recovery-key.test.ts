// The owner's recovery key checked against a staged restore (`staged-recovery-key.ts`, `Secrets.stageRecoveryKey`), on
// p4's real servers (`restored-pi.ts`), the new Pi still the new one:
// - the old Pi's key opens the staged values: written as its vault's key beside the new Pi's data directory, the vault
//   answered (none when that key was here already);
// - a restore that failed before its mark removes the key file it wrote, again safely; never the new Pi's own key;
// - another Pi's key, or text that is no key, opens none: refused (`recovery-key-wrong`), nothing written;
// - a backup taken during a migration: the key Settings showed then (the switched-to vault's) is written for that vault;
// - a staged Pi that keeps no secret: nothing to check, nothing written.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { testServer } from "@earendil-works/p4/v1/testing";
import { fileVaultKeyPath } from "../file-vault.ts";
import { secretsPlugin } from "../plugin.ts";
import { recoveryKeyOf, selection, stageKey, unstageKey, withRestore } from "./restored-pi.ts";

it("writes the old Pi's key beside the data directory once it opens the staged values", async () => {
	await withRestore(async () => {}, {
		stage: async (newPi, staged, old) => {
			assert.equal(await stageKey(newPi, staged, old.recoveryKey), old.vault, "it answers the vault it wrote");
			assert.equal(existsSync(fileVaultKeyPath(newPi.dataDir, old.vault)), true, "the old vault's key is here");
			assert.equal(await stageKey(newPi, staged, old.recoveryKey), null, "a key here already is not its to remove");
		},
	});
});

it("removes the key file it wrote for a restore that failed, never the new Pi's own key", async () => {
	await withRestore(async () => {}, {
		stage: async (newPi, staged, old) => {
			await stageKey(newPi, staged, old.recoveryKey);
			await unstageKey(newPi, old.vault);
			await unstageKey(newPi, old.vault);
			assert.equal(existsSync(dirname(fileVaultKeyPath(newPi.dataDir, old.vault))), false, "removed, again too");
			const own = (await selection(newPi)).primaryVault;
			assert.ok(own !== null);
			await unstageKey(newPi, own.vault);
			assert.equal(existsSync(fileVaultKeyPath(newPi.dataDir, own.vault)), true, "the new Pi's key stays");
		},
	});
});

it("refuses a key that opens none of the staged values, writing nothing", async () => {
	await withRestore(async () => {}, {
		stage: async (newPi, staged, old) => {
			const wrong = { code: secretsPlugin.id("recovery-key-wrong") };
			await assert.rejects(stageKey(newPi, staged, await recoveryKeyOf(newPi)), wrong, "another Pi's key");
			await assert.rejects(stageKey(newPi, staged, "not a key"), wrong, "no key's text");
			assert.equal(existsSync(dirname(fileVaultKeyPath(newPi.dataDir, old.vault))), false, "nothing written");
		},
	});
});

it("writes the switched-to vault's key of a backup taken during a migration", async () => {
	await withRestore(async () => {}, {
		midMigration: true,
		stage: async (newPi, staged, old) => {
			const migrated = old.migrated;
			assert.ok(migrated !== undefined);
			await stageKey(newPi, staged, migrated.recoveryKey);
			assert.equal(existsSync(fileVaultKeyPath(newPi.dataDir, migrated.vault)), true);
			assert.equal(existsSync(dirname(fileVaultKeyPath(newPi.dataDir, old.vault))), false, "the source's isn't");
		},
	});
});

it("checks nothing for a staged Pi that keeps no secret", async () => {
	const staged = await mkdtemp(join(tmpdir(), "p4-staged-"));
	const newPi = await testServer({}, context);
	try {
		await mkdir(join(staged, "server"));
		// A server store with no table of the secrets plugin.
		new DatabaseSync(join(staged, "server", "store.sqlite")).close();
		await stageKey(newPi, staged, "not a key");
	} finally {
		await newPi.close(context);
		await rm(staged, { recursive: true, force: true });
	}
});
