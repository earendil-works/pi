// The owner's recovery key typed on the restore card, checked against the Pi a restore staged (`Secrets.stageRecoveryKey`)
// before the restore is marked: it must be the key of the staged Pi's primary vault (its fingerprint the vault
// selection's), and one of that vault's values must open with it. The decision is staged first, beside the restored
// stores (`STAGED_KEY_FILE`: that vault, for this restore), then the key is written as that vault's
// key beside the data directory (the file vault's `restoreKey`, which removes a key it published if its write fails
// after), so the vault's carry-over after the restart keeps the old vault only for this restore's key, never for a key
// file another restore, cut off after writing it, left behind. The old key is decided here, once: nothing asks for it
// after the restart. A staged store keeping no value has nothing to check, and the key is not written. A restore that
// fails or is cancelled after the key was written removes it again (`Secrets.unstageRecoveryKey`), so none is left.

import { createHash } from "node:crypto";
import { open, readFile } from "node:fs/promises";
import { join } from "node:path";
import {
	type Context,
	checkValue,
	findDocument,
	loadContent,
	obj,
	type Static,
	str,
	ThingId,
} from "@earendil-works/pi-roam/v1";
import { openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { EncryptedValueStore } from "./encrypted-value-store.ts";
import type { FileVaultBackend } from "./file-vault.ts";
import { secretsPlugin } from "./plugin.ts";
import { recoveryKeyBytes } from "./recovery-key.ts";
import { decrypt } from "./secret-encryption.ts";
import { secretError } from "./vault-backends.ts";
import { RegisteredVault } from "./vault-selection.ts";

/**
 * The file, in the staging folder and then in the data directory, that says this restore was given the old Pi's key:
 * the restored primary vault it opened (its id and fingerprint, no secret) and the restore attempt it was made for (the
 * id the vault's carried record holds, `VaultCarryOver`), so a decision another attempt left is never taken as this
 * one's.
 */
export const STAGED_KEY_FILE = "secrets-restore-key.json";

/** A restore's decision on the old Pi's key (`STAGED_KEY_FILE`). */
const StagedKey = obj({ vault: ThingId, fingerprint: str({ pattern: "^[a-f0-9]{64}$" }), attempt: str({ min: 1 }) });

/** A restore's decision on the old Pi's key. */
export type StagedKey = Static<typeof StagedKey>;

/**
 * Checks recovery key `key` against the server store a restore staged in the staging folder `staged`: it must be the
 * staged Pi's primary vault's key and open one of that vault's values. Then stages the decision (`STAGED_KEY_FILE`,
 * for this restore attempt, `attempt()`; first, so a key is never published without it) and writes the key through
 * `files` as that vault's key (a key it published is removed again when its write fails after). Refused with
 * `recovery-key-wrong` when it is not that key or opens none of its values, nothing written; nothing when the store
 * keeps no value. Answers the vault whose key file it wrote, for a restore that fails after it to remove again
 * (`null`: none written, also when that key was here already).
 */
export async function stageRecoveryKey(
	staged: string,
	key: string,
	attempt: () => Promise<string>,
	files: FileVaultBackend,
	context: Context,
): Promise<ThingId | null> {
	const found = await primaryValues(join(staged, "server", "store.sqlite"));
	if (found.kind === "none") return null;
	const bytes = recoveryKeyBytes(key);
	if (bytes === undefined) throw secretError("recovery-key-wrong");
	try {
		const fingerprint = createHash("sha256").update(bytes).digest("hex");
		const { primary, values } = found;
		// The primary vault's key, nothing else: a migration's source can't be kept by a key typed here.
		if (fingerprint !== primary.fingerprint) throw secretError("recovery-key-wrong");
		// Its values authenticate with it (any one: a row of the backup may be damaged); a vault with none is told by its
		// fingerprint alone.
		if (values.length > 0 && !values.some((row) => opens(row, bytes))) throw secretError("recovery-key-wrong");
		await writeStaged(join(staged, STAGED_KEY_FILE), {
			vault: primary.vault,
			fingerprint: primary.fingerprint,
			attempt: await attempt(),
		});
		const here = await present(files, primary, context);
		// A key here already is kept as it is, not claimed: only what a cut-off write left beside it goes.
		if (here) await files.clearTemporaries(primary.vault, context);
		else await files.restoreKey(primary.vault, fingerprint, bytes, context);
		// A key here already (restored on its own machine, or copied over) is not this restore's to remove later.
		return here ? null : primary.vault;
	} finally {
		bytes.fill(0);
	}
}

/** The decision of the restore that staged data directory `dataDir`'s Pi on its old key; `undefined`: none. */
export async function stagedKeyIn(dataDir: string): Promise<StagedKey | undefined> {
	let text: string;
	try {
		text = await readFile(join(dataDir, STAGED_KEY_FILE), "utf8");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
		throw error;
	}
	let given: unknown;
	try {
		given = JSON.parse(text);
	} catch {
		given = undefined;
	}
	// A file this plugin wrote, read back (a trust boundary): one it did not write gives no key.
	return checkValue(StagedKey, given) === undefined ? (given as StagedKey) : undefined;
}

/** Writes `decision` to `path` (0600) and flushes it: the restore's mark follows, and with it the restart. */
async function writeStaged(path: string, decision: StagedKey): Promise<void> {
	const handle = await open(path, "w", 0o600);
	try {
		await handle.writeFile(JSON.stringify(decision));
		await handle.sync();
	} finally {
		await handle.close();
	}
}

/** Whether vault `vault`'s key is here already. */
async function present(files: FileVaultBackend, vault: RegisteredVault, context: Context): Promise<boolean> {
	try {
		(await files.loadKey(vault.vault, vault.fingerprint, context)).fill(0);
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
 * What the staged server store at `path` keeps: no value at all (`none`: nothing to check), or its primary vault and
 * that vault's values (maybe none, during a migration whose new vault holds nothing yet).
 */
type StagedValues =
	| { readonly kind: "none" }
	| { readonly kind: "kept"; readonly primary: RegisteredVault; readonly values: readonly StoredValue[] };

/**
 * The staged server store's values and its primary vault, read on the closed, staged file: the values in SQL by
 * Chord's naming of a plugin's tables (`<object type>:<table>`), the vault selection through Chord's document reads.
 */
async function primaryValues(path: string): Promise<StagedValues> {
	const database = await openNodeSqliteDatabase(path, { mode: "read-only" });
	try {
		const name = `${EncryptedValueStore.name}:${secretsPlugin.id("encrypted-values")}`;
		const table = `"${name}"`;
		// No such table: the staged Pi never kept a secret.
		if (
			(await database.get("SELECT 1 AS one FROM sqlite_master WHERE type = 'table' AND name = ?", name)) ===
			undefined
		) {
			return { kind: "none" };
		}
		if ((await database.get(`SELECT 1 AS one FROM ${table} LIMIT 1`)) === undefined) return { kind: "none" };
		const primary = await primaryVault(database);
		// Values but no vault recorded: a store the secrets plugin did not write; no key opens it.
		if (primary === undefined) throw secretError("recovery-key-wrong");
		const rows = await database.all<Record<string, unknown>>(
			`SELECT token, thing, vault, nonce, ciphertext, tag FROM ${table} WHERE vault = ? ORDER BY token`,
			primary.vault,
		);
		return { kind: "kept", primary, values: rows.filter(isStoredValue) };
	} finally {
		await database.close();
	}
}

/** A staged store opened read-only. */
type StagedStore = Awaited<ReturnType<typeof openNodeSqliteDatabase>>;

/** The staged store's primary vault, from its vault selection document (`vault-custody`, either version). */
async function primaryVault(database: StagedStore): Promise<RegisteredVault | undefined> {
	const address = { owner: EncryptedValueStore.name, namespace: "chord", kind: secretsPlugin.id("vault-custody") };
	const record = await findDocument(database, address);
	if (record === undefined) return undefined;
	const { value, version } = await loadContent(database, record.id, "current");
	// A document this plugin wrote, read back from a file (a trust boundary): version 1 named the vault `active`.
	const named = (value as { readonly primaryVault?: unknown; readonly active?: unknown } | null) ?? {};
	const primary = version === 1 ? named.active : named.primaryVault;
	return checkValue(RegisteredVault, primary) === undefined ? (primary as RegisteredVault) : undefined;
}

/** Whether `row`, a row read back from a file (a trust boundary), has a stored value's text cells. */
function isStoredValue(row: Record<string, unknown>): row is StoredValue {
	return ["token", "thing", "vault", "nonce", "ciphertext", "tag"].every((column) => typeof row[column] === "string");
}
