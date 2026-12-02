// The bundled vault keeps only a private AES key beside the Pi data directory, outside Chord backups.

import { createHash, randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { FILE_VAULT } from "./contract.server.ts";
import { SECRET_KEY_BYTES } from "./sealed-value.ts";
import { type SecretVaultBackend, secretVaultError } from "./vaults.ts";

/** Supplies owned key buffers and keeps no copy in memory between calls. */
export function fileVault(dataDir: () => string): SecretVaultBackend {
	let provisioning: Promise<void> | undefined;
	const keyPath = () => {
		const directory = dataDir();
		return join(dirname(directory), `.${basename(directory)}.secrets-key`);
	};
	return {
		id: FILE_VAULT,
		availability: () => "available",
		activeKey: async () => {
			const path = keyPath();
			// All first writes wait until the exclusive key file is complete. Do not hold any key bytes in the promise.
			provisioning ??= prepareKey(path).catch((error: unknown) => {
				provisioning = undefined;
				throw error;
			});
			await provisioning;
			const value = await readKey(path);
			if (value === undefined) throw secretVaultError("access_denied");
			return { reference: keyReference(value), value };
		},
		keyByReference: async (reference) => {
			const value = await readKey(keyPath());
			if (value === undefined) throw secretVaultError("access_denied");
			if (keyReference(value) === reference) return value;
			value.fill(0);
			throw secretVaultError("access_denied");
		},
	};
}

/** Ensures a private key exists before the vault's first write. */
async function prepareKey(path: string): Promise<void> {
	const existing = await readKey(path);
	if (existing === undefined) await createKey(path);
	else existing.fill(0);
}

/** Reads the same file whose mode and size were checked; a missing key is never created here. */
async function readKey(path: string): Promise<Buffer | undefined> {
	const key = Buffer.alloc(SECRET_KEY_BYTES);
	try {
		const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
		try {
			const info = await handle.stat();
			if (!info.isFile() || (info.mode & 0o077) !== 0 || info.size !== SECRET_KEY_BYTES) {
				throw secretVaultError("access_denied");
			}
			if ((await handle.read(key, 0, key.byteLength, 0)).bytesRead !== key.byteLength) {
				throw secretVaultError("access_denied");
			}
		} finally {
			await handle.close();
		}
		return key;
	} catch (error) {
		key.fill(0);
		if (hasCode(error, "ENOENT")) return undefined;
		throw secretVaultError("access_denied");
	}
}

/** Provisions only for a write and never replaces an existing key, even on an error. */
async function createKey(path: string): Promise<void> {
	const key = randomBytes(SECRET_KEY_BYTES);
	try {
		const handle = await open(path, "wx", 0o600);
		try {
			await handle.writeFile(key);
			await handle.sync();
		} finally {
			await handle.close();
		}
	} catch (error) {
		if (!hasCode(error, "EEXIST")) throw secretVaultError("access_denied");
	} finally {
		key.fill(0);
	}
}

/** A fingerprint of the random key distinguishes a restored key from a different key at the same path. */
function keyReference(key: Uint8Array): string {
	return createHash("sha256").update(key).digest("hex");
}

function hasCode(error: unknown, code: string): boolean {
	return error instanceof Error && "code" in error && error.code === code;
}
