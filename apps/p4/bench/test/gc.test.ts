// The skeleton and runner benches' server plugin (`bench/plugins/gc`): installed in a launched Pi's user root, its
// command `bench.gc` runs V8's full, memory-reducing collection in the server (the server's `--trace-gc` shows it, a
// collection the test asked for) and answers V8's `heapUsed` and `external` in bytes; two in a row of an idle server
// answer the same heap within 1 MiB, half the threshold of the row it decides (`SERVER_HEAP_THRESHOLD`), and
// `settledServer` reads it with the server's settled USS.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { COMMAND } from "../../src/install.ts";
import { askServer } from "../../src/local-socket.ts";
import { eventually } from "../../test/until.ts";
import { GC_PLUGIN, settledServer } from "../support/memory.ts";

/** The case's directory. */
let root: string;

beforeEach(async () => {
	root = await mkdtemp(join(tmpdir(), "p4-bench-gc-"));
});

afterEach(async () => {
	await rm(root, { recursive: true, force: true });
});

/** What `bench.gc` answers on the server of `dataDir`. */
async function collect(dataDir: string): Promise<{ heapUsed: number; external: number }> {
	const reply = await askServer(dataDir, { kind: "command", name: "bench.gc" }, 60_000);
	assert.ok(reply.kind === "answered" && reply.answer.kind === "answer", JSON.stringify(reply));
	return reply.answer.value as { heapUsed: number; external: number };
}

/** A full, memory-reducing collection asked for by code (`gc`), in V8's `--trace-gc` line. */
const ASKED = /Mark-Compact \(reduce\).* testing; GC in old space requested/;

describe("the gc plugin", () => {
	it("runs a full collection on command and answers the server's heap", { timeout: 120_000 }, async () => {
		const dataDir = join(root, "pi");
		await mkdir(dataDir, { mode: 0o700 });
		await cp(GC_PLUGIN, join(dataDir, "plugins", "gc"), { recursive: true });
		// The server as the benches launch it, its standard output (the port, then V8's collections) kept.
		const server = spawn(process.execPath, ["--trace-gc", ...COMMAND, "server", "--dir", dataDir, "--port", "0"], {
			stdio: ["ignore", "pipe", "inherit"],
			env: { ...process.env, NODE_COMPILE_CACHE: undefined },
		});
		const exited = new Promise((resolve) => server.once("exit", resolve));
		let out = "";
		server.stdout.on("data", (chunk: Buffer) => {
			out += chunk.toString();
		});
		try {
			await eventually(
				() => out,
				(text) => /port \d+/.test(text),
				60_000,
			);
			assert.doesNotMatch(out, ASKED);
			const first = await collect(dataDir);
			await eventually(
				() => out,
				(text) => ASKED.test(text),
			);
			const second = await collect(dataDir);
			for (const { heapUsed, external } of [first, second]) {
				assert.ok(Number.isFinite(heapUsed) && heapUsed > 1024 * 1024, `heapUsed ${heapUsed}`);
				assert.ok(Number.isFinite(external) && external > 0, `external ${external}`);
			}
			const moved = second.heapUsed + second.external - (first.heapUsed + first.external);
			assert.ok(Math.abs(moved) < 1024 * 1024, `the heap moved by ${moved} bytes between two collections`);
			const memory = await settledServer(dataDir, server.pid!);
			assert.ok(memory.heap > 1024 * 1024 && memory.uss > memory.heap / 2, JSON.stringify(memory));
		} finally {
			server.kill("SIGTERM");
			await exited;
		}
	});
});
