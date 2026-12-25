// The data directory's channels on Windows (`src/local-pipe.ts`): a channel's pipe name is fixed by its socket path
// whatever the letters' case, and is a lock (a second listen is held, the name free again once closed); a key is new at
// each write, read whole, private, and removed only by the holder that wrote it; a nonce is checked as one; a proof
// answers its own nonce under its own key only, and a line of any length is compared without a throw; a pre-rename
// build's pipe and proof are named apart from Pi Roam's. The pipe cases run on Windows only: elsewhere a pipe's name
// would be a socket file in the working directory.

import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	dropKey,
	isNonce,
	isProof,
	listenPipe,
	newKey,
	newNonce,
	PRE_RENAME_PIPES,
	pipeOf,
	proofOf,
	readKey,
} from "../src/local-pipe.ts";

let dir: string;

beforeEach(async () => {
	dir = await mkdtemp(join(tmpdir(), "pi-roam-pipe-"));
});

afterEach(async () => {
	await rm(dir, { recursive: true, force: true });
});

describe("a channel's pipe", () => {
	it("is named by its socket path whatever the letters' case, one name per channel", () => {
		const server = "C:\\Users\\ann\\AppData\\Local\\Pi\\pis\\default\\server.sock";
		assert.match(pipeOf(server), /^\\\\\.\\pipe\\pi-roam-[0-9a-f]{32}$/);
		assert.equal(pipeOf(server), pipeOf(server.toUpperCase()), "Windows names a file whatever its case");
		assert.notEqual(pipeOf(server), pipeOf(server.replace("server.sock", "supervisor.sock")));
	});

	it(
		"is a lock: a second listen is held, and the name is free again once the holder closes",
		{
			skip: process.platform !== "win32",
		},
		async () => {
			const path = join(dir, "server.sock");
			const first = createServer();
			assert.equal(await listenPipe(first, path), true);
			const second = createServer();
			assert.equal(await listenPipe(second, path), false, "another holder of the name");
			await new Promise<void>((resolve) => first.close(() => resolve()));
			assert.equal(await listenPipe(second, path), true, "free once its holder closed");
			await new Promise<void>((resolve) => second.close(() => resolve()));
		},
	);
});

describe("a channel's key", () => {
	it("is new at each write, read whole, and private", async () => {
		const path = join(dir, "server.sock");
		assert.equal(await readKey(path), undefined, "none before its holder wrote one");
		const first = await newKey(path);
		assert.match(first, /^[0-9a-f]{64}$/);
		assert.equal(await readKey(path), first);
		assert.equal(await readFile(join(dir, "server.key"), "utf8"), first, "beside the socket path, named after it");
		const second = await newKey(path);
		assert.notEqual(second, first);
		assert.equal(await readKey(path), second);
		if (process.platform !== "win32") assert.equal((await stat(join(dir, "server.key"))).mode & 0o777, 0o600);
	});

	it("is removed only by the holder that wrote it: a newer holder's stays", async () => {
		const path = join(dir, "server.sock");
		const old = await newKey(path);
		const current = await newKey(path);
		dropKey(path, old);
		assert.equal(await readKey(path), current, "a newer holder's key");
		dropKey(path, current);
		assert.equal(await readKey(path), undefined);
		dropKey(path, current);
	});
});

describe("a pre-rename build's channel", () => {
	it("is named `p4-` with the same hash, and its proof is under its own label: neither is Pi Roam's", () => {
		const server = "C:\\Users\\ann\\AppData\\Local\\Pi\\pis\\default\\server.sock";
		assert.equal(pipeOf(server, PRE_RENAME_PIPES), pipeOf(server).replace("\\pipe\\pi-roam-", "\\pipe\\p4-"));
		const key = "k".repeat(64);
		const nonce = newNonce();
		assert.equal(isProof(proofOf(key, nonce, PRE_RENAME_PIPES), key, nonce, PRE_RENAME_PIPES), true);
		assert.equal(
			isProof(proofOf(key, nonce, PRE_RENAME_PIPES), key, nonce),
			false,
			"an old proof proves no Pi Roam holder",
		);
	});
});

describe("a proof", () => {
	it("answers its own nonce under its own key only", () => {
		const key = "a".repeat(64);
		const nonce = newNonce();
		assert.equal(isProof(proofOf(key, nonce), key, nonce), true);
		assert.equal(isProof(proofOf(key, nonce), key, newNonce()), false, "another nonce: a replay");
		assert.equal(isProof(proofOf("b".repeat(64), nonce), key, nonce), false, "another key: not this Pi's holder");
	});

	it("is compared without a throw whatever the length of the line", () => {
		const key = "a".repeat(64);
		const nonce = newNonce();
		for (const line of ["", "x", `${proofOf(key, nonce)}0`, "ä".repeat(64)]) {
			assert.equal(isProof(line, key, nonce), false, JSON.stringify(line));
		}
	});
});

describe("a nonce", () => {
	it("is 32 lower-case hex digits, new each time; nothing else is taken for one", () => {
		const nonce = newNonce();
		assert.equal(isNonce(nonce), true);
		assert.notEqual(newNonce(), nonce);
		for (const line of ["", nonce.slice(1), `${nonce}0`, nonce.toUpperCase().replace(/[0-9]/g, "A"), "{}"]) {
			assert.equal(isNonce(line), false, JSON.stringify(line));
		}
	});
});
