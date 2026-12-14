// The owner's recovery key typed on the restore card, checked against the Pi a restore staged (`Secrets.stageRecoveryKey`)
// before the restore is marked: a value of the staged server store, one per vault there, must open with it; then it is
// written as that vault's key beside the data directory (the file vault's `restoreKey`), so the restored Pi starts
// with its old key here and keeps its secrets. The old key is decided here, once: nothing asks for it after the
// restart. A staged store keeping no value has nothing to check, and the key is not written. A restore that fails or is
// cancelled after the key was written removes it again (`Secrets.unstageRecoveryKey`), so none is left behind.

import { createHash } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Context, ThingId } from "@earendil-works/p4/v1";
import type { FileVaultBackend } from "./file-vault.ts";
import { secretsPlugin } from "./plugin.ts";
import { recoveryKeyBytes } from "./recovery-key.ts";
import { decrypt } from "./secret-encryption.ts";
import { secretError } from "./vault-backends.ts";

/**
 * Checks recovery key `key` against the server store a restore staged in the staging folder `staged`, and writes it
 * through `files` as the key of the vault one of whose values it opens; refused with `recovery-key-wrong` when it opens
 * none (nothing written), nothing when the store keeps no value. Answers the vault whose key file it wrote, for a
 * restore that fails after it to remove again (`null`: none written, also when that key was here already).
 */
export async function stageRecoveryKey(
	staged: string,
	key: string,
	files: FileVaultBackend,
	context: Context,
): Promise<ThingId | null> {
	const rows = valuesByVault(join(staged, "server", "store.sqlite"));
	if (rows.length === 0) return null;
	const bytes = recoveryKeyBytes(key);
	if (bytes === undefined) throw secretError("recovery-key-wrong");
	try {
		const vault = rows.find((row) => opens(row, bytes))?.vault;
		if (vault === undefined) throw secretError("recovery-key-wrong");
		const fingerprint = createHash("sha256").update(bytes).digest("hex");
		// A key here already (restored on its own machine, or copied over) is not this restore's to remove later.
		if (await present(files, vault, fingerprint, context)) return null;
		await files.restoreKey(vault, fingerprint, bytes, context);
		return vault;
	} finally {
		bytes.fill(0);
	}
}

/** Whether vault `vault`'s key with fingerprint `fingerprint` is here already. */
async function present(files: FileVaultBackend, vault: ThingId, fingerprint: string, context: Context) {
	try {
		(await files.loadKey(vault, fingerprint, context)).fill(0);
		return true;
	} catch {
		return false;
	}
}

/** A stored value as its row holds it: its binding and its ciphertext. */
type StoredValue = {
	readonly token: string;
	readonly thing: ThingId;
	readonly vault: ThingId;
	readonly nonce: string;
	readonly ciphertext: string;
	readonly tag: string;
};

/** Whether `key` opens `row`'s value (its plaintext cleared at once). */
function opens(row: StoredValue, key: Uint8Array): boolean {
	try {
		decrypt(row, key).fill(0);
		return true;
	} catch {
		return false;
	}
}

/**
 * One stored value per vault in the server store at `path`, read in SQL by Chord's naming of a plugin's tables
 * (`<object type>:<table>`) on the closed, staged file; none when the store has no such table (it kept no secret).
 */
function valuesByVault(path: string): readonly StoredValue[] {
	const database = new DatabaseSync(path, { readOnly: true });
	try {
		const table = `${secretsPlugin.id("encrypted-value-store")}:${secretsPlugin.id("encrypted-values")}`;
		// Any one row of each vault: a key opens all of its vault's values or none.
		const rows = database
			.prepare(`SELECT token, thing, vault, nonce, ciphertext, tag FROM "${table}" GROUP BY vault`)
			.all();
		return rows.filter(isStoredValue);
	} catch (error) {
		if (error instanceof Error && /^no such table/.test(error.message)) return [];
		throw error;
	} finally {
		database.close();
	}
}

/** Whether `row`, a row read back from a file (a trust boundary), has a stored value's text cells. */
function isStoredValue(row: Record<string, unknown>): row is StoredValue {
	return ["token", "thing", "vault", "nonce", "ciphertext", "tag"].every((column) => typeof row[column] === "string");
}
