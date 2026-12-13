// The data directory's channels on Windows: a named pipe per channel where POSIX has a socket file, the key its holder
// writes at each start, and the proof a client checks before it trusts the holder or sends it anything.
//
// Node binds no socket file on Windows, only named pipes, and a pipe's name lives in one namespace of the whole machine,
// which any local user may take while nobody holds it. So a channel's pipe has a fixed name (a hash of its socket
// path) and is its lock, as the socket file is on POSIX: whoever listens on it first holds it, and the kernel frees the
// name when the holder exits, so nothing is ever stale and no take guard is needed. Another user who takes the name
// first keeps p4 from starting, refused with the pipe's name (a denial of service, as the UI's port allows on every
// system), but cannot answer as p4: after it listens the holder writes a new key into the data directory, which its
// profile's access list keeps private, and proves it holds that key before the client sends its request. Other users
// may open the holder's pipe (a pipe's default access list lets everyone read) but cannot write to it, and the holder
// writes nothing before a client's nonce.

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync, unlinkSync } from "node:fs";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import type { Server } from "node:net";
import { basename, dirname, join } from "node:path";

/**
 * The pipe of the channel whose socket path is `path`: `\\.\pipe\p4-<32 hex digits of the path's SHA-256>`. Windows
 * paths name a file whatever their letters' case, so the path is hashed in lower case.
 */
export function pipeOf(path: string): string {
	return `\\\\.\\pipe\\p4-${createHash("sha256").update(path.toLowerCase()).digest("hex").slice(0, 32)}`;
}

/**
 * Makes `server` listen on the pipe of the channel `path`: `true` once it listens, `false` when another process holds
 * the name (libuv makes a pipe's first instance only where no other process has made one).
 */
export function listenPipe(server: Server, path: string): Promise<boolean> {
	return new Promise<boolean>((resolve, reject) => {
		const failed = (error: NodeJS.ErrnoException): void => {
			if (error.code === "EADDRINUSE") resolve(false);
			else reject(error);
		};
		server.once("error", failed);
		server.listen(pipeOf(path), () => {
			server.removeListener("error", failed);
			resolve(true);
		});
	});
}

/** The key file of the channel `path`: `<name>.key` beside its socket path (`server.sock`: `server.key`). */
function keyFileOf(path: string): string {
	return join(dirname(path), `${basename(path, ".sock")}.key`);
}

/**
 * Writes a new key for the channel `path` (32 random bytes, hex) and answers it. Written beside and renamed into place,
 * so a client never reads half a key.
 */
export async function newKey(path: string): Promise<string> {
	const key = randomBytes(32).toString("hex");
	const file = keyFileOf(path);
	const temporary = join(dirname(file), `.${randomBytes(9).toString("base64url")}.tmp`);
	await writeFile(temporary, key, { flag: "wx", mode: 0o600 });
	await rename(temporary, file).catch(async (error: unknown) => {
		await rm(temporary, { force: true });
		throw error;
	});
	return key;
}

/** Removes the key file of the channel `path` while it still holds `key`: a newer holder's stays. Synchronous: runs at exit. */
export function dropKey(path: string, key: string): void {
	try {
		const file = keyFileOf(path);
		if (readFileSync(file, "utf8") === key) unlinkSync(file);
	} catch {
		// Gone already.
	}
}

/**
 * The key of the channel `path` as its holder wrote it, or `undefined` while there is none, or while it can't be read
 * because a new holder renames its own over it (Windows answers a file being replaced with `EPERM` or `EBUSY`): the
 * proof then fails, and the client's one retry reads the new key (`exchange`).
 */
export async function readKey(path: string): Promise<string | undefined> {
	return readFile(keyFileOf(path), "utf8").catch((error: NodeJS.ErrnoException) => {
		if (error.code === "ENOENT" || error.code === "EPERM" || error.code === "EBUSY") return undefined;
		throw error;
	});
}

/** A client's nonce: 16 random bytes, hex, new for each connection, so no proof answers twice. */
export function newNonce(): string {
	return randomBytes(16).toString("hex");
}

/** Whether `line` can be a client's nonce (a trust boundary: whatever process opened the pipe wrote it). */
export function isNonce(line: string): boolean {
	return /^[0-9a-f]{32}$/.test(line);
}

/** The holder's proof for `nonce`: HMAC-SHA256 under `key` of a label and the nonce, hex. */
export function proofOf(key: string, nonce: string): string {
	return createHmac("sha256", key).update("p4-channel-v1\0").update(nonce).digest("hex");
}

/** Whether `line` is the proof for `nonce` under `key`, compared in constant time (a trust boundary: the holder's line). */
export function isProof(line: string, key: string, nonce: string): boolean {
	const said = Buffer.from(line, "utf8");
	const expected = Buffer.from(proofOf(key, nonce), "utf8");
	return said.length === expected.length && timingSafeEqual(said, expected);
}
