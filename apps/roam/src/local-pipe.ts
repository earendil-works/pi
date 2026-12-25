// The data directory's channels on Windows: a named pipe per channel and the proof a client checks before trusting it.
//
// Node binds only named pipes on Windows, and a pipe's name lives in one machine-wide namespace any local user may take
// while nobody holds it. So a channel's pipe has a fixed name (a hash of its socket path) and is its lock: the first
// listener holds it and the kernel frees the name when it exits, so nothing is stale and no take guard is needed.
// Another user who takes the name first keeps Pi Roam from starting (a denial of service, as the UI's port allows on
// every system) but cannot answer as Pi Roam: after it listens, the holder writes a new key into the data directory,
// private by its profile's access list, and proves it holds that key before the client sends its request. Other users
// may open the pipe (its default access list lets everyone read) but cannot write to it, and the holder writes nothing
// before a client's nonce.

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync, unlinkSync } from "node:fs";
import { readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import type { Server } from "node:net";
import { basename, dirname, join } from "node:path";

/**
 * How a channel's pipe is named and how its holder proves itself: Pi Roam's own, and those of the builds before the
 * rename (ERNDL-1192, 4f2e95903b, 2026-12-21), whose servers a newer `pi-roam` finds and stops on an upgrade
 * (`pre-rename.ts`). Both keep the same key file, so only the names and the proof's label differ.
 */
export type PipeNaming = { readonly prefix: string; readonly label: string };

/** Pi Roam's pipes. */
export const PI_ROAM_PIPES: PipeNaming = { prefix: "pi-roam", label: "pi-roam-channel-v1" };

/** The pipes of the builds before the rename. */
export const PRE_RENAME_PIPES: PipeNaming = { prefix: "p4", label: "p4-channel-v1" };

/** Where Windows lists the pipes that exist. */
const PIPES = "\\\\.\\pipe\\";

/**
 * The pipe of the channel whose socket path is `path`: `\\.\pipe\pi-roam-<32 hex digits of the path's SHA-256>`
 * (under `naming`'s prefix). Windows paths name a file whatever their letters' case, so the path is hashed in lower case.
 */
export function pipeOf(path: string, naming = PI_ROAM_PIPES): string {
	return `${PIPES}${naming.prefix}-${createHash("sha256").update(path.toLowerCase()).digest("hex").slice(0, 32)}`;
}

/**
 * Whether a process holds the pipe of the channel `path` under `naming`: read from Windows' listing of its pipes, as
 * opening the pipe would connect to its holder as a client.
 */
export async function pipeHeld(path: string, naming: PipeNaming): Promise<boolean> {
	const name = pipeOf(path, naming).slice(PIPES.length);
	return (await readdir(PIPES)).includes(name);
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
export function proofOf(key: string, nonce: string, naming = PI_ROAM_PIPES): string {
	return createHmac("sha256", key).update(`${naming.label}\0`).update(nonce).digest("hex");
}

/** Whether `line` is the proof for `nonce` under `key`, compared in constant time (a trust boundary: the holder's line). */
export function isProof(line: string, key: string, nonce: string, naming = PI_ROAM_PIPES): boolean {
	const said = Buffer.from(line, "utf8");
	const expected = Buffer.from(proofOf(key, nonce, naming), "utf8");
	return said.length === expected.length && timingSafeEqual(said, expected);
}
