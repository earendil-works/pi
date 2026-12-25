// A server of a build from before the rename on Windows (`src/pre-rename.ts`): found by its pipes' names, stopped as its
// own build asks (its supervisor told to stop), and its key left alone by a newer holder, which takes no channel while
// the old one holds its pipe. Each case plays the old holder: its pipe named `p4-<hash>`, its proof under the old
// label, its key in the same key file. Windows only, as the pipes are; elsewhere nothing is ever held.

import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { newKey, PRE_RENAME_PIPES, pipeOf, proofOf } from "../src/local-pipe.ts";
import { serverSocket, supervisorSocket, takeSocket } from "../src/local-socket.ts";
import { preRenameHeld, stopPreRename } from "../src/pre-rename.ts";

let dataDir: string;
const held: Server[] = [];

beforeEach(async () => {
	dataDir = await mkdtemp(join(tmpdir(), "pi-roam-pre-rename-"));
});

afterEach(async () => {
	for (const server of held.splice(0)) await new Promise((resolve) => server.close(resolve));
	await rm(dataDir, { recursive: true, force: true });
});

/** Plays a pre-rename build's holder of the channel `path`: proves itself, answers `answer`, and closes on a stop. */
async function oldHolder(path: string, answer: (request: { readonly kind: string }) => unknown): Promise<Server> {
	let key = "";
	const server = createServer((socket: Socket) => {
		let text = "";
		let proven = false;
		socket.on("data", (chunk) => {
			text += chunk.toString("utf8");
			for (let end = text.indexOf("\n"); end !== -1; end = text.indexOf("\n")) {
				const line = text.slice(0, end);
				text = text.slice(end + 1);
				if (!proven) {
					proven = true;
					socket.write(`${proofOf(key, line, PRE_RENAME_PIPES)}\n`);
					continue;
				}
				const request = JSON.parse(line) as { readonly kind: string };
				socket.end(`${JSON.stringify(answer(request))}\n`);
				if (request.kind === "stop") server.close();
			}
		});
	});
	await new Promise<void>((resolve) => server.listen(pipeOf(path, PRE_RENAME_PIPES), resolve));
	key = await newKey(path);
	held.push(server);
	return server;
}

describe("a pre-rename server", { skip: process.platform !== "win32" }, () => {
	it("is found by its pipe's name, and none is found once it is gone", async () => {
		assert.equal(await preRenameHeld(dataDir), false);
		const server = await oldHolder(supervisorSocket(dataDir), () => ({ kind: "supervising", pid: 1, server: null }));
		assert.equal(await preRenameHeld(dataDir), true);
		await new Promise((resolve) => server.close(resolve));
		assert.equal(await preRenameHeld(dataDir), false);
	});

	it("is stopped as its own build asks: its supervisor told to stop", async () => {
		const asked: string[] = [];
		await oldHolder(supervisorSocket(dataDir), (request) => {
			asked.push(request.kind);
			return request.kind === "stop" ? { kind: "stopping" } : { kind: "invalid" };
		});
		assert.equal(await stopPreRename(dataDir, Date.now() + 5000), "stopped");
		assert.deepEqual(asked, ["stop"]);
		assert.equal(await preRenameHeld(dataDir), false);
	});

	it("keeps its key: a newer holder takes no channel while the old one holds its pipe", async () => {
		await oldHolder(serverSocket(dataDir), () => ({ kind: "invalid" }));
		const key = await readFile(join(dataDir, "server.key"), "utf8");
		assert.deepEqual(await takeSocket(serverSocket(dataDir), context), { kind: "held" });
		assert.equal(await readFile(join(dataDir, "server.key"), "utf8"), key, "the old holder's key stays");
	});

	it("stops nothing when none runs", async () => {
		assert.equal(await stopPreRename(dataDir, Date.now() + 1000), "not running");
	});
});

describe("off Windows", { skip: process.platform === "win32" }, () => {
	it("no pre-rename server is ever held", async () => {
		assert.equal(await preRenameHeld(dataDir), false);
		assert.equal(await stopPreRename(dataDir, Date.now() + 1000), "not running");
	});
});
