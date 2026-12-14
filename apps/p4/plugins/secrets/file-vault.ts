// The native filesystem implementation of the built-in `pi.secrets.file` kind: key generation, storage, validation and
// retrieval, and the two writes only the file vault has (`FileVaultBackend`): a key the owner pastes back
// (`restoreKey`) and the removal of one no vault uses (`removeKey`). Secret values and ciphertext never enter the file
// vault. The key file is protected by the system's own file protection, by one set of rules per system: on POSIX an
// owner and modes it checks (`POSIX_KEY_FILES`); on Windows the profile's access list, which Node can neither read nor
// set (`WINDOWS_KEY_FILES`).

import { createHash, randomBytes } from "node:crypto";
import { constants, type Stats } from "node:fs";
import { chmod, type FileHandle, link, lstat, mkdtemp, open, readdir, rename, rm, rmdir } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import type { Context, ThingId } from "@earendil-works/p4/v1";
import { FileVaultKind } from "./contract.ts";
import { SECRET_KEY_BYTES, sanitizeVaultError, secretError, type VaultBackend } from "./vault-backends.ts";

/**
 * The built-in file vault's key custody: `VaultBackends`' entry for `FileVaultKind`, with the writes only a vault whose
 * key the owner can hold has. Key files beside the data directory are written and removed only through it.
 */
export type FileVaultBackend = VaultBackend & {
	/**
	 * Durably writes `key` as vault `vault`'s key, the owner's recovery key typed back at a restore: refused with
	 * `recovery-key-wrong` before anything is written unless its fingerprint is `fingerprint`; a key already there is
	 * never replaced, and answers `key-missing` when it is another one; a key it published is removed again when its
	 * write fails after.
	 */
	restoreKey(vault: ThingId, fingerprint: string, key: Uint8Array, context: Context): Promise<void>;
	/** Durably removes vault `vault`'s key file and its folder if nothing else is in it; safe to repeat. */
	removeKey(vault: ThingId, context: Context): Promise<void>;
	/** Removes what a key write for vault `vault` cut off left (`clearTemporaries`), its key untouched. */
	clearTemporaries(vault: ThingId, context: Context): Promise<void>;
};

/** The built-in file vault's key custody, its keys beside `dataDir()`. */
export function fileVaultBackend(dataDir: () => string): FileVaultBackend {
	const custodian = new FileVaults(dataDir);
	return {
		kind: FileVaultKind.name,
		provisionKey: (vault) => provisionFileVaultKey(dataDir(), vault),
		loadKey: (vault, fingerprint, ctx) => custodian.loadKey(vault, fingerprint, ctx),
		restoreKey: (vault, fingerprint, key, ctx) => custodian.restoreKey(vault, fingerprint, key, ctx),
		removeKey: (vault, ctx) => custodian.removeKey(vault, ctx),
		clearTemporaries: async (vault) => {
			try {
				await clearTemporaries(dirname(fileVaultKeyPath(dataDir(), vault)));
			} catch (error) {
				throw sanitizeVaultError(error);
			}
		},
	};
}

/** Vault backend `backend` as the built-in file vault's; refused with `no-recovery-key` for another kind's, which keeps its own key. */
export function fileVaultOf(backend: VaultBackend): FileVaultBackend {
	if (backend.kind !== FileVaultKind.name) throw secretError("no-recovery-key");
	// The lookup answers the backend the kind's own plugin contributed (`vaultBackendByKind`): for `FileVaultKind`, this
	// plugin's, made by `fileVaultBackend`.
	return backend as FileVaultBackend;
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

	/** See `FileVaultBackend.restoreKey`. */
	async restoreKey(vault: ThingId, fingerprint: string, key: Uint8Array, _context: Context): Promise<void> {
		// Checked before anything is written: a wrong or mistyped key leaves no file.
		if (createHash("sha256").update(key).digest("hex") !== fingerprint) throw secretError("recovery-key-wrong");
		const dataDir = this.#dataDir();
		const path = fileVaultKeyPath(dataDir, vault);
		const before = await vaultPathInfo(path).catch((error: unknown) => {
			throw sanitizeVaultError(error);
		});
		try {
			// A restore is the one writer of this vault's key now: what an earlier one, cut off, left half written goes
			// first.
			await clearTemporaries(dirname(path)).catch((error: unknown) => {
				throw sanitizeVaultError(error);
			});
			if ((await writeKey(dataDir, vault, key)) !== fingerprint) throw secretError("key-missing");
		} catch (error) {
			// A key this call published, its write failed after (its folder's flush): rolled back, so no caller is left
			// with a key it doesn't know of. One there before is never touched.
			if (before === undefined) await this.removeKey(vault, _context).catch(() => {});
			throw error;
		}
	}

	/**
	 * See `FileVaultBackend.removeKey`: the key's folder checked first without following a link (a folder swapped for
	 * a link or junction is refused, nothing removed; a real one is removed whoever owns it and whatever its mode); then only the key file the vault published and the temporaries a
	 * write cut off left (`clearTemporaries`), then its folder if nothing else is in it (a file someone put beside the
	 * key stays, its folder with it).
	 */
	async removeKey(vault: ThingId, _context: Context): Promise<void> {
		const dataDir = this.#dataDir();
		const path = fileVaultKeyPath(dataDir, vault);
		const directory = dirname(path);
		try {
			const rules = keyFileRules();
			const info = await vaultPathInfo(directory);
			// A real folder, whoever owns it and whatever its mode (one copied by hand): only a link or junction in its
			// place is refused. The owner and mode rules are for reading the key.
			if (info !== undefined && !info.isDirectory()) throw secretError("access-denied");
			if (info !== undefined) {
				await rm(path, { force: true });
				await clearTemporaries(directory);
				await rules.syncDirectory(directory);
				await rmdir(directory).catch((error: unknown) => {
					if (!["ENOENT", "ENOTEMPTY", "EEXIST"].includes(String(fsCode(error)))) throw error;
				});
			} else {
				await clearTemporaries(directory);
			}
			await rules.syncDirectory(dirname(dataDir));
		} catch (error) {
			throw sanitizeVaultError(error);
		}
	}
}

/**
 * Removes what a key write cut off left for the key folder `directory`, by the writers' exact names only: a folder
 * staged beside it (`<folder>.tmp-` and mkdtemp's six characters, `createKey`: its key file, then the folder if that
 * empties it) and a file staged in it (`.key-` and twelve hex digits, `publishKey`). Only for a vault no write is under
 * way for: a restore writing its key, or a key removed. Never read through a link: only real folders and files go.
 */
async function clearTemporaries(directory: string): Promise<void> {
	const parent = dirname(directory);
	const staged = `${basename(directory)}${STAGED_FOLDER}`;
	for (const name of await readdir(parent)) {
		if (!name.startsWith(staged) || !MKDTEMP_SUFFIX.test(name.slice(staged.length))) continue;
		const folder = join(parent, name);
		if ((await vaultPathInfo(folder))?.isDirectory() !== true) continue;
		const file = join(folder, KEY_FILE_NAME);
		if ((await vaultPathInfo(file))?.isFile() === true) await rm(file, { force: true });
		await rmdir(folder).catch((error: unknown) => {
			if (!["ENOENT", "ENOTEMPTY", "EEXIST"].includes(String(fsCode(error)))) throw error;
		});
	}
	if ((await vaultPathInfo(directory))?.isDirectory() !== true) return;
	for (const name of await readdir(directory)) {
		if (!STAGED_FILE.test(name)) continue;
		const file = join(directory, name);
		if ((await vaultPathInfo(file))?.isFile() === true) await rm(file, { force: true });
	}
}

/** The suffix of a key folder staged beside its final place (`createKey`), before mkdtemp's random part. */
const STAGED_FOLDER = ".tmp-";

/** mkdtemp's random part: six characters of `[A-Za-z0-9]`. */
const MKDTEMP_SUFFIX = /^[A-Za-z0-9]{6}$/;

/** The prefix of a key file staged in its folder (`publishKey`), before its random part. */
const STAGED_FILE_PREFIX = ".key-";

/** A key file staged in its folder (`publishKey`): the prefix and six random bytes in hex. */
const STAGED_FILE = /^\.key-[0-9a-f]{12}$/;

/** Durably provisions a vault's key if absent and returns its fingerprint. */
export async function provisionFileVaultKey(dataDir: string, vault: ThingId): Promise<string> {
	const key = randomBytes(SECRET_KEY_BYTES);
	try {
		return await writeKey(dataDir, vault, key);
	} finally {
		key.fill(0);
	}
}

/**
 * Durably writes `key` as vault `vault`'s key if it has none here, and returns the fingerprint of the key it has then:
 * a key already there is never replaced.
 */
async function writeKey(dataDir: string, vault: ThingId, key: Uint8Array): Promise<string> {
	try {
		const path = fileVaultKeyPath(dataDir, vault);
		await createKey(path, key);
		const { fingerprint, value } = await readKey(path);
		value.fill(0);
		await keyFileRules().syncDirectory(dirname(dataDir));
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
	// The extra byte detects growth between stat and read without allocating for an untrusted file size.
	const keyFile = Buffer.alloc(KEY_FILE_BYTES + 1);
	try {
		const bytesRead = await keyFileRules().read(path, keyFile);
		if (bytesRead !== KEY_FILE_BYTES || !keyFile.subarray(0, KEY_FILE_HEADER.length).equals(KEY_FILE_HEADER)) {
			throw secretError("access-denied");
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

/**
 * How a key file is read and its directory made durable on this system, chosen once per call (`POSIX_KEY_FILES`,
 * `WINDOWS_KEY_FILES`): nothing else in this file asks which system it is.
 */
type KeyFileRules = {
	/**
	 * Reads the key file `path` into `keyFile` and answers how many bytes it read; refuses with `key-missing` when it or
	 * its directory is absent, with `access-denied` when either is not as the file vault made it.
	 */
	readonly read: (path: string, keyFile: Buffer) => Promise<number>;
	/**
	 * The key's directory `path` as the file vault made it: refused with `key-missing` when it is absent, with
	 * `access-denied` when it is not as the file vault made it.
	 */
	readonly directory: (path: string) => Promise<Stats>;
	/** Makes the entries of the directory `path` durable. */
	readonly syncDirectory: (path: string) => Promise<void>;
};

/** This system's rules for a key file. */
function keyFileRules(): KeyFileRules {
	return process.platform === "win32" ? WINDOWS_KEY_FILES : POSIX_KEY_FILES;
}

/**
 * POSIX: the key's directory is this user's with mode 0700 and its file this user's with mode 0600 or 0400, both
 * opened without following a link, the directory checked again after the file is opened.
 */
const POSIX_KEY_FILES: KeyFileRules = {
	read: async (path, keyFile) => readPosixKeyFileIn(path, await posixDirectory(dirname(path)), keyFile),
	directory: posixDirectory,
	syncDirectory: async (path) => {
		const directory = await open(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
		try {
			await directory.sync();
		} finally {
			await directory.close();
		}
	},
};

async function posixDirectory(path: string): Promise<Stats> {
	const directory = await openVaultPath(path, constants.O_DIRECTORY);
	if (directory === undefined) throw secretError("key-missing");
	try {
		const info = await directory.stat();
		if (info.uid !== process.getuid?.() || (info.mode & 0o7777) !== 0o700) throw secretError("access-denied");
		return info;
	} finally {
		await directory.close();
	}
}

async function readPosixKeyFileIn(path: string, openedDirectory: Stats, keyFile: Buffer): Promise<number> {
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
		return await readAll(file, keyFile);
	} finally {
		await file.close();
	}
}

async function openVaultPath(path: string, flags: number) {
	return open(path, constants.O_RDONLY | constants.O_NOFOLLOW | flags).catch(openRefusal);
}

/**
 * Windows: no owner or mode Node can read or set (`stat` answers fixed modes, `chmod` only flips read-only), and no
 * `O_NOFOLLOW`. The key is the owner's through the access list of the folder it is made in, as the Pi's directories
 * are (`WINDOWS_DIRS` in `src/files.ts`: under the profile, the user's, SYSTEM's and the Administrators'); a data
 * directory outside the profile is warned about there, its key folder beside it included. What is checked is what
 * the file vault made: a real directory and a real file of the key's size, neither a link nor a junction, the same
 * ones before and after the file is opened.
 */
const WINDOWS_KEY_FILES: KeyFileRules = {
	read: readWindowsKeyFile,
	directory: (path) => realEntry(path, (info) => info.isDirectory()),
	// Windows has no fsync of a directory (Node's fails there); a rename's entry is the file system's journal's.
	syncDirectory: async () => {},
};

async function readWindowsKeyFile(path: string, keyFile: Buffer): Promise<number> {
	const directory = await realEntry(dirname(path), (info) => info.isDirectory());
	const linked = await realEntry(path, (info) => info.isFile() && info.size === KEY_FILE_BYTES);
	const file = await open(path, "r").catch(openRefusal);
	if (file === undefined) throw secretError("key-missing");
	try {
		// Node has no open that refuses a link: the opened file and its directory must be the ones checked above.
		const opened = await file.stat();
		const current = await realEntry(dirname(path), (info) => info.isDirectory());
		if (
			opened.dev !== linked.dev ||
			opened.ino !== linked.ino ||
			current.dev !== directory.dev ||
			current.ino !== directory.ino
		) {
			throw secretError("access-denied");
		}
		return await readAll(file, keyFile);
	} finally {
		await file.close();
	}
}

/** The entry `path` itself (a link or junction is not followed): `key-missing` when absent, refused unless `fits`. */
async function realEntry(path: string, fits: (info: Stats) => boolean): Promise<Stats> {
	const info = await vaultPathInfo(path);
	if (info === undefined) throw secretError("key-missing");
	if (!fits(info)) throw secretError("access-denied");
	return info;
}

/** Reads `file` into `buffer` until it is full or the file ends; answers the bytes read. */
async function readAll(file: FileHandle, buffer: Buffer): Promise<number> {
	let totalBytesRead = 0;
	while (totalBytesRead < buffer.length) {
		const { bytesRead } = await file.read(buffer, totalBytesRead, buffer.length - totalBytesRead, totalBytesRead);
		if (bytesRead === 0) break;
		totalBytesRead += bytesRead;
	}
	return totalBytesRead;
}

/** An open's failure: `undefined` for an absent entry, `access-denied` for one the file vault did not make. */
function openRefusal(error: unknown): undefined {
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
}

async function createKey(path: string, key: Uint8Array): Promise<void> {
	const directory = dirname(path);
	// A directory left without its key file (the key removed by hand, a restore's copy cut short) takes it in place.
	if ((await vaultPathInfo(directory)) !== undefined) return publishKey(path, key);
	const staged = await mkdtemp(`${directory}${STAGED_FOLDER}`);
	try {
		await chmod(staged, 0o700);
		await writeKeyFile(join(staged, KEY_FILE_NAME), key);
		await keyFileRules().syncDirectory(staged);
		// A rename cannot replace a nonempty key directory (POSIX: EEXIST or ENOTEMPTY, Windows: EPERM). Do not
		// replace any preexisting path; the caller validates the path that won a concurrent provisioning race.
		if ((await vaultPathInfo(directory)) !== undefined) return;
		await rename(staged, directory).catch(async (error: unknown) => {
			if ((await vaultPathInfo(directory)) === undefined) throw error;
		});
	} finally {
		await rm(staged, { recursive: true, force: true }).catch(() => {});
	}
}

/**
 * Publishes `key` at `path` in its existing directory when no key file is there: the directory checked first, the file
 * written beside it under a name of its own and linked into place, which neither replaces an existing file nor follows
 * a link. A key file already there stays; the caller reads which key it is.
 */
async function publishKey(path: string, key: Uint8Array): Promise<void> {
	if ((await vaultPathInfo(path)) !== undefined) return;
	const directory = dirname(path);
	const rules = keyFileRules();
	await rules.directory(directory);
	const staged = join(directory, `${STAGED_FILE_PREFIX}${randomBytes(6).toString("hex")}`);
	try {
		await writeKeyFile(staged, key);
		await link(staged, path).catch((error: unknown) => {
			// Another write won the race: its key stays.
			if (fsCode(error) !== "EEXIST") throw error;
		});
	} finally {
		await rm(staged, { force: true }).catch(() => {});
	}
	await rules.syncDirectory(directory);
}

async function writeKeyFile(path: string, key: Uint8Array): Promise<void> {
	const file = await open(path, "wx", 0o600);
	const keyFile = Buffer.alloc(KEY_FILE_BYTES);
	try {
		KEY_FILE_HEADER.copy(keyFile);
		keyFile.set(key, KEY_FILE_HEADER.length);
		// A restrictive umask can make the file unreadable to its owner; do not publish that mode.
		await file.chmod(0o600);
		await file.writeFile(keyFile);
		await file.sync();
	} finally {
		keyFile.fill(0);
		await file.close();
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
