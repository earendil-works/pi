// The native filesystem implementation of the built-in `@earendil-works/p4-secrets.file` kind: key generation, storage,
// validation and retrieval. Secret values and ciphertext never enter the file vault. This implementation relies on
// POSIX filesystem protections; Windows needs equivalent ACL or native key protection.

import { createHash, randomFillSync } from "node:crypto";
import { constants, type Stats } from "node:fs";
import { chmod, lstat, mkdtemp, open, rename, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import type { Context, ThingId } from "@earendil-works/p4/v1";
import { SECRET_KEY_BYTES, sanitizeVaultError, secretError } from "./vault-backends.ts";

/** The built-in file key custodian, which returns fresh key buffers and keeps no in-memory cache. */
export class FileVaultCustodian {
	readonly #dataDir: () => string;

	constructor(dataDir: () => string) {
		this.#dataDir = dataDir;
	}

	/** Supplies the fixed vault's active key and immutable reference for a new encrypted value. */
	async activeKey(vault: ThingId, _context: Context): Promise<{ keyReference: string; value: Uint8Array }> {
		return this.#loadKey(vault);
	}

	/** Supplies the retained key only when its immutable reference matches the fixed vault's key. */
	async keyByReference(vault: ThingId, keyReference: string, _context: Context): Promise<Uint8Array> {
		const key = await this.#loadKey(vault);
		if (key.keyReference === keyReference) return key.value;
		key.value.fill(0);
		throw secretError("key_missing");
	}

	async #loadKey(vault: ThingId) {
		try {
			return await readKey(fileVaultKeyPath(this.#dataDir(), vault));
		} catch (error) {
			throw sanitizeVaultError(error);
		}
	}
}

/** Ensures a new file vault's key is durably stored before the vault thing is committed, to avoid races */
export async function provisionFileVaultKey(dataDir: string, vault: ThingId): Promise<void> {
	try {
		const path = fileVaultKeyPath(dataDir, vault);
		await createKey(path);
		(await readKey(path)).value.fill(0);
		await syncDirectory(dirname(dataDir));
	} catch (error) {
		throw sanitizeVaultError(error);
	}
}

const KEY_FILE_NAME = "key";

/** Returns the path to the file vault's protected key file beside the Pi data directory and outside its backups. */
export function fileVaultKeyPath(dataDir: string, vault: ThingId): string {
	const scope = createHash("sha256").update(vault).digest("hex");
	return join(dirname(dataDir), `.${basename(dataDir)}.secrets-key-${scope}`, KEY_FILE_NAME);
}

const KEY_FILE_HEADER = Buffer.from([0x50, 0x34, 0x53, 0x4b, 1]); // P4SK, version 1
const KEY_FILE_BYTES = KEY_FILE_HEADER.length + SECRET_KEY_BYTES;

async function readKey(path: string) {
	const directory = await openVaultPath(dirname(path), constants.O_DIRECTORY);
	if (directory === undefined) throw secretError("key_missing");
	const keyFile = Buffer.alloc(KEY_FILE_BYTES + 1);
	try {
		try {
			const directoryInfo = await directory.stat();
			if (directoryInfo.uid !== process.getuid?.() || (directoryInfo.mode & 0o7777) !== 0o700) {
				throw secretError("access_denied");
			}
			await readKeyFile(path, directoryInfo, keyFile);
		} finally {
			await directory.close();
		}
		const keyBytes = keyFile.subarray(KEY_FILE_HEADER.length, KEY_FILE_BYTES);
		return {
			keyReference: createHash("sha256").update(keyBytes).digest("hex"),
			value: Uint8Array.from(keyBytes),
		};
	} finally {
		keyFile.fill(0);
	}
}

async function readKeyFile(path: string, openedDirectory: Stats, keyFile: Buffer): Promise<void> {
	// O_NONBLOCK lets the type check reject a FIFO without waiting for a writer.
	const file = await openVaultPath(path, constants.O_NONBLOCK);
	if (file === undefined) throw secretError("key_missing");
	try {
		// Node has no descriptor-relative open. Check that the path still names the private directory we opened.
		const currentDirectory = await vaultPathInfo(dirname(path));
		if (currentDirectory === undefined) throw secretError("key_missing");
		if (
			currentDirectory.dev !== openedDirectory.dev ||
			currentDirectory.ino !== openedDirectory.ino ||
			currentDirectory.uid !== openedDirectory.uid ||
			currentDirectory.mode !== openedDirectory.mode
		) {
			throw secretError("access_denied");
		}
		const keyFileInfo = await file.stat();
		const keyFileMode = keyFileInfo.mode & 0o7777;
		if (
			!keyFileInfo.isFile() ||
			keyFileInfo.uid !== openedDirectory.uid ||
			(keyFileMode !== 0o400 && keyFileMode !== 0o600) ||
			keyFileInfo.size !== KEY_FILE_BYTES
		) {
			throw secretError("access_denied");
		}
		// The extra byte detects growth between stat and read without allocating for an untrusted file size.
		let totalBytesRead = 0;
		while (totalBytesRead < keyFile.length) {
			const { bytesRead } = await file.read(
				keyFile,
				totalBytesRead,
				keyFile.length - totalBytesRead,
				totalBytesRead,
			);
			if (bytesRead === 0) break;
			totalBytesRead += bytesRead;
		}
		if (totalBytesRead !== KEY_FILE_BYTES || !keyFile.subarray(0, KEY_FILE_HEADER.length).equals(KEY_FILE_HEADER)) {
			throw secretError("access_denied");
		}
	} finally {
		await file.close();
	}
}

async function openVaultPath(path: string, flags: number) {
	return open(path, constants.O_RDONLY | constants.O_NOFOLLOW | flags).catch((error: unknown) => {
		switch (fsCode(error)) {
			case "ENOENT":
				return undefined;
			case "ELOOP":
			case "ENOTDIR":
			case "EACCES":
			case "EPERM":
			case "ENXIO":
				throw secretError("access_denied");
			default:
				throw error;
		}
	});
}

async function createKey(path: string): Promise<void> {
	const directory = dirname(path);
	if ((await vaultPathInfo(directory)) !== undefined) return;
	const staged = await mkdtemp(join(dirname(directory), ".secrets-key-"));
	try {
		await chmod(staged, 0o700);
		await writeKeyFile(join(staged, KEY_FILE_NAME));
		await syncDirectory(staged);
		// POSIX rename cannot replace a nonempty key directory. Do not replace any preexisting path; the caller
		// validates the path that won a concurrent provisioning race.
		if ((await vaultPathInfo(directory)) !== undefined) return;
		await rename(staged, directory).catch((error: unknown) => {
			switch (fsCode(error)) {
				case "EEXIST":
				case "ENOTEMPTY":
				case "ENOTDIR":
				case "EISDIR":
					return;
				default:
					throw error;
			}
		});
	} finally {
		await rm(staged, { recursive: true, force: true }).catch(() => {});
	}
}

async function writeKeyFile(path: string): Promise<void> {
	const file = await open(path, "wx", 0o600);
	const keyFile = Buffer.alloc(KEY_FILE_BYTES);
	try {
		KEY_FILE_HEADER.copy(keyFile);
		randomFillSync(keyFile, KEY_FILE_HEADER.length, SECRET_KEY_BYTES);
		// A restrictive umask can make the file unreadable to its owner; do not publish that mode.
		await file.chmod(0o600);
		await file.writeFile(keyFile);
		await file.sync();
	} finally {
		keyFile.fill(0);
		await file.close();
	}
}

async function syncDirectory(path: string): Promise<void> {
	const directory = await open(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
	try {
		await directory.sync();
	} finally {
		await directory.close();
	}
}

async function vaultPathInfo(path: string) {
	return lstat(path).catch((error: unknown) => {
		if (fsCode(error) === "ENOENT") return undefined;
		throw error;
	});
}

// Node's filesystem errors are untrusted; only their finite errno code affects the result.
function fsCode(error: unknown): unknown {
	return error instanceof Error && "code" in error ? error.code : undefined;
}
