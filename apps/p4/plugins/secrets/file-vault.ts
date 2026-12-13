// The native filesystem implementation of the built-in `pi.secrets.file` kind: key generation, storage,
// validation and retrieval. Secret values and ciphertext never enter the file vault. This implementation relies on
// POSIX filesystem protections (an owner and modes it checks); Windows needs equivalent ACL or native key protection, so
// there it refuses every key with `not-on-windows`, saying "p4 on Windows is in progress (ERNDL-1059)".

import { createHash, randomFillSync } from "node:crypto";
import { constants, type Stats } from "node:fs";
import { chmod, lstat, mkdtemp, open, rename, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import type { Context, ThingId } from "@earendil-works/p4/v1";
import { FileVaultKind } from "./contract.ts";
import { SECRET_KEY_BYTES, sanitizeVaultError, secretError, type VaultBackend } from "./vault-backends.ts";

/** The built-in file vault's key custody (`VaultBackends`' entry for `FileVaultKind`), its keys beside `dataDir()`. */
export function fileVaultBackend(dataDir: () => string): VaultBackend {
	if (process.platform === "win32") {
		const refused = (): Promise<never> => Promise.reject(secretError("not-on-windows"));
		return { kind: FileVaultKind.name, provisionKey: refused, loadKey: refused };
	}
	const custodian = new FileVaults(dataDir);
	return {
		kind: FileVaultKind.name,
		provisionKey: (vault) => provisionFileVaultKey(dataDir(), vault),
		loadKey: (vault, fingerprint, ctx) => custodian.loadKey(vault, fingerprint, ctx),
	};
}

/** The built-in file key custodian, which returns fresh key buffers and keeps no in-memory cache. */
export class FileVaults {
	readonly #dataDir: () => string;

	constructor(dataDir: () => string) {
		this.#dataDir = dataDir;
	}

	/** Supplies the vault's one key only if it matches the persisted fingerprint. */
	async loadKey(vault: ThingId, fingerprint: string, _context: Context): Promise<Uint8Array> {
		try {
			const key = await readKey(fileVaultKeyPath(this.#dataDir(), vault));
			if (key.fingerprint === fingerprint) return key.value;
			key.value.fill(0);
			throw secretError("key-missing");
		} catch (error) {
			throw sanitizeVaultError(error);
		}
	}
}

/** Durably provisions a vault's key if absent and returns its fingerprint. */
export async function provisionFileVaultKey(dataDir: string, vault: ThingId): Promise<string> {
	try {
		const path = fileVaultKeyPath(dataDir, vault);
		await createKey(path);
		const { fingerprint, value } = await readKey(path);
		value.fill(0);
		await syncDirectory(dirname(dataDir));
		return fingerprint;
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
	if (directory === undefined) throw secretError("key-missing");
	const keyFile = Buffer.alloc(KEY_FILE_BYTES + 1);
	try {
		try {
			const directoryInfo = await directory.stat();
			if (directoryInfo.uid !== process.getuid?.() || (directoryInfo.mode & 0o7777) !== 0o700) {
				throw secretError("access-denied");
			}
			await readKeyFile(path, directoryInfo, keyFile);
		} finally {
			await directory.close();
		}
		const keyBytes = keyFile.subarray(KEY_FILE_HEADER.length, KEY_FILE_BYTES);
		return {
			fingerprint: createHash("sha256").update(keyBytes).digest("hex"),
			value: Uint8Array.from(keyBytes),
		};
	} finally {
		keyFile.fill(0);
	}
}

async function readKeyFile(path: string, openedDirectory: Stats, keyFile: Buffer): Promise<void> {
	// O_NONBLOCK lets the type check reject a FIFO without waiting for a writer.
	const file = await openVaultPath(path, constants.O_NONBLOCK);
	if (file === undefined) throw secretError("key-missing");
	try {
		// Node has no descriptor-relative open. Check that the path still names the private directory we opened.
		const currentDirectory = await vaultPathInfo(dirname(path));
		if (currentDirectory === undefined) throw secretError("key-missing");
		if (
			currentDirectory.dev !== openedDirectory.dev ||
			currentDirectory.ino !== openedDirectory.ino ||
			currentDirectory.uid !== openedDirectory.uid ||
			currentDirectory.mode !== openedDirectory.mode
		) {
			throw secretError("access-denied");
		}
		const keyFileInfo = await file.stat();
		const keyFileMode = keyFileInfo.mode & 0o7777;
		if (
			!keyFileInfo.isFile() ||
			keyFileInfo.uid !== openedDirectory.uid ||
			(keyFileMode !== 0o400 && keyFileMode !== 0o600) ||
			keyFileInfo.size !== KEY_FILE_BYTES
		) {
			throw secretError("access-denied");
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
			throw secretError("access-denied");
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
				throw secretError("access-denied");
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
