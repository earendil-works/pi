// The owner's recovery key checked against a staged restore (`staged-recovery-key.ts`, `Secrets.stageRecoveryKey`), on
// Pi Roam's real servers (`restored-pi.ts`), the new Pi still the new one:
// - the old Pi's key opens the staged values: written as its vault's key beside the new Pi's data directory, the vault
//   answered (none when that key was here already);
// - a restore that failed before its mark removes the key file it wrote, again safely; never the new Pi's own key;
// - a key whose write fails after it was published is removed again, the decision staged before it;
// - another Pi's key, or text that is no key, opens none: refused (`recovery-key-wrong`), nothing written;
// - a backup taken during a migration: the key Settings showed then (the switched-to vault's, its primary) is written
//   for that vault; the source vault's key is refused;
// - the primary vault's values are tried until one opens (a damaged one before it is no refusal); none opening refuses
//   even the right key;
// - a staged Pi that keeps no secret (no table, or an empty one): nothing to check, nothing written.
// Its cases pin the staging on the new Pi: the restore itself (the restart on the staged stores) is
// `restore-carry-over.test.ts`'s.
//
// Two backups for the file's cases (`backUp`: the old Pi's, one of them taken during a migration), which they only read;
// each case stages one in a folder of its own for a new Pi of its own, the only Pi whose key files it writes.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import fs, { mkdir, mkdtemp, rm } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { testServer } from "@earendil-works/pi-roam/v1/testing";
import { fileVaultKeyPath } from "../file-vault.ts";
import { secretsPlugin } from "../plugin.ts";
import { STAGED_KEY_FILE } from "../staged-recovery-key.ts";
import { type Backup, backUp, recoveryKeyOf, selection, stageKey, unstageKey, withStaged } from "./restored-pi.ts";

/** The old Pi's backup, and one taken during a migration (the second vault switched to). */
let backup: Backup;
let midMigration: Backup;

before(async () => {
	[backup, midMigration] = await Promise.all([backUp(), backUp({ midMigration: true })]);
});

after(async () => {
	await Promise.all([backup?.close(), midMigration?.close()]);
});

it("writes the old Pi's key beside the data directory once it opens the staged values", async () => {
	await withStaged(backup, async (newPi, staged, old) => {
		assert.equal(await stageKey(newPi, staged, old.recoveryKey), old.vault, "it answers the vault it wrote");
		assert.equal(existsSync(fileVaultKeyPath(newPi.dataDir, old.vault)), true, "the old vault's key is here");
		assert.equal(await stageKey(newPi, staged, old.recoveryKey), null, "a key here already is not its to remove");
	});
});

it("removes the key file it wrote for a restore that failed, never the new Pi's own key", async () => {
	await withStaged(backup, async (newPi, staged, old) => {
		await stageKey(newPi, staged, old.recoveryKey);
		await unstageKey(newPi, old.vault);
		await unstageKey(newPi, old.vault);
		assert.equal(existsSync(dirname(fileVaultKeyPath(newPi.dataDir, old.vault))), false, "removed, again too");
		const own = (await selection(newPi)).primaryVault;
		assert.ok(own !== null);
		await unstageKey(newPi, own.vault);
		assert.equal(existsSync(fileVaultKeyPath(newPi.dataDir, own.vault)), true, "the new Pi's key stays");
	});
});

// POSIX only: the failure stood in for is the folder's flush, which Windows doesn't do (its journal keeps the entry).
it(
	"removes the key it published when its write fails after, staging the decision first",
	{ skip: process.platform === "win32" },
	async (t) => {
		await withStaged(backup, async (newPi, staged, old) => {
			// The last step of the key's write, the flush of the folder beside the data directory, fails once.
			failOpenOnce(t, dirname(newPi.dataDir));
			await assert.rejects(stageKey(newPi, staged, old.recoveryKey), { code: secretsPlugin.id("vault-failed") });
			assert.equal(existsSync(dirname(fileVaultKeyPath(newPi.dataDir, old.vault))), false, "no key left behind");
			assert.equal(existsSync(join(staged, STAGED_KEY_FILE)), true, "the decision was staged first");
		});
	},
);

/** Fails the next open of `path` during case `t` (a filesystem's flush failing), in the server's code too. */
function failOpenOnce(t: TestContext, path: string): void {
	const open = fs.open;
	const restore = () => {
		failing.mock.restore();
		syncBuiltinESMExports();
	};
	const failing = t.mock.method(fs, "open", async (...args: Parameters<typeof open>) => {
		if (String(args[0]) !== path) return open(...args);
		restore();
		throw Object.assign(new Error("EIO: the flush failed"), { code: "EIO" });
	});
	// Synced to the named exports too (`import { open } from "node:fs/promises"`, the plugin's module), and back.
	syncBuiltinESMExports();
	t.after(restore);
}

it("refuses a key that opens none of the staged values, writing nothing", async () => {
	await withStaged(backup, async (newPi, staged, old) => {
		const wrong = { code: secretsPlugin.id("recovery-key-wrong") };
		await assert.rejects(stageKey(newPi, staged, await recoveryKeyOf(newPi)), wrong, "another Pi's key");
		await assert.rejects(stageKey(newPi, staged, "not a key"), wrong, "no key's text");
		assert.equal(existsSync(dirname(fileVaultKeyPath(newPi.dataDir, old.vault))), false, "nothing written");
	});
});

it("writes the switched-to vault's key of a backup taken during a migration", async () => {
	await withStaged(midMigration, async (newPi, staged, old) => {
		const migrated = old.migrated;
		assert.ok(migrated !== undefined);
		await stageKey(newPi, staged, migrated.recoveryKey);
		assert.equal(existsSync(fileVaultKeyPath(newPi.dataDir, migrated.vault)), true);
		assert.equal(existsSync(dirname(fileVaultKeyPath(newPi.dataDir, old.vault))), false, "the source's isn't");
	});
});

it("refuses the key of a migration's source vault: only the primary vault's is kept", async () => {
	await withStaged(midMigration, async (newPi, staged, old) => {
		await assert.rejects(stageKey(newPi, staged, old.recoveryKey), {
			code: secretsPlugin.id("recovery-key-wrong"),
		});
		assert.equal(existsSync(dirname(fileVaultKeyPath(newPi.dataDir, old.vault))), false, "nothing written");
	});
});

it("tries the primary vault's values until one opens: a damaged one before it is no refusal", async () => {
	await withStaged(backup, async (newPi, staged, old) => {
		// A copy of its one value, sorted first, its tag damaged; Chord's own columns (`$v`) copied as they are.
		damage(staged, (database, table) => {
			const columns = database
				.prepare(`PRAGMA table_info(${table})`)
				.all()
				.map((column) => `"${String(column.name)}"`);
			const copied = columns.map((column) =>
				column === '"token"' ? "'!'" : column === '"tag"' ? "'AAAAAAAAAAAAAAAAAAAAAA=='" : column,
			);
			database.prepare(`INSERT INTO ${table} SELECT ${copied.join(", ")} FROM ${table} LIMIT 1`).run();
		});
		assert.equal(await stageKey(newPi, staged, old.recoveryKey), old.vault);
	});
});

it("refuses the right key when none of the primary vault's values opens with it", async () => {
	await withStaged(backup, async (newPi, staged, old) => {
		damage(staged, (database, table) =>
			database.prepare(`UPDATE ${table} SET tag = 'AAAAAAAAAAAAAAAAAAAAAA=='`).run(),
		);
		await assert.rejects(stageKey(newPi, staged, old.recoveryKey), {
			code: secretsPlugin.id("recovery-key-wrong"),
		});
		assert.equal(existsSync(dirname(fileVaultKeyPath(newPi.dataDir, old.vault))), false, "nothing written");
	});
});

it("checks nothing for a staged Pi whose secrets table is empty", async () => {
	await withStaged(backup, async (newPi, staged) => {
		damage(staged, (database, table) => database.prepare(`DELETE FROM ${table}`).run());
		assert.equal(await stageKey(newPi, staged, "not a key"), null);
	});
});

/** Changes the secrets table of the server store staged in `staged` with `change` (a backup damaged on its way). */
function damage(staged: string, change: (database: DatabaseSync, table: string) => unknown): void {
	const database = new DatabaseSync(join(staged, "server", "store.sqlite"));
	try {
		change(database, `"${secretsPlugin.id("encrypted-value-store")}:${secretsPlugin.id("encrypted-values")}"`);
	} finally {
		database.close();
	}
}

it("checks nothing for a staged Pi that keeps no secret", async () => {
	const staged = await mkdtemp(join(tmpdir(), "pi-roam-staged-"));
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
