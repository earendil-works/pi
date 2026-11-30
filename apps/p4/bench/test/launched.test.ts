// The benches' launched servers (`bench/support/launched.ts`): a server `launchTracked` launched is stopped whatever
// ends the bench: when the bench ends on an uncaught error, when it gets SIGTERM (it then exits 143), and by
// `withServer` when the function given it throws.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { COMMAND } from "../../src/install.ts";
import { alive } from "../../test/support.ts";
import { eventually } from "../../test/until.ts";
import { launchTracked, withServer } from "../support/launched.ts";

/** The modules a bench process imports, as such a process imports them. */
const LAUNCHED = fileURLToPath(new URL("../support/launched.ts", import.meta.url));
const INSTALL = fileURLToPath(new URL("../../src/install.ts", import.meta.url));

/** A source run has no compile cache, whatever this shell set (as the benches launch). */
const ENV = { ...process.env, NODE_COMPILE_CACHE: undefined };

/** The case's directory: the servers' data directories go in it. */
let root: string;

beforeEach(async () => {
	root = await mkdtemp(join(tmpdir(), "p4-bench-launched-"));
});

afterEach(async () => {
	await rm(root, { recursive: true, force: true });
});

/** A bench process: it launches a server on `dataDir`, prints its pid, then runs `then` (a statement). */
function benchScript(dataDir: string, then: string): string {
	return [
		`import { launchTracked } from ${JSON.stringify(LAUNCHED)};`,
		`import { COMMAND } from ${JSON.stringify(INSTALL)};`,
		`const env = { ...process.env, NODE_COMPILE_CACHE: undefined };`,
		`const server = await launchTracked(COMMAND, ${JSON.stringify(dataDir)}, env);`,
		'console.log("pid " + server.pid);',
		then,
	].join("\n");
}

/** Starts a bench process running `script`; resolves with it and its server's pid once the server runs. */
async function bench(script: string) {
	const child = spawn(process.execPath, ["--input-type=module", "--conditions=source", "-e", script], {
		stdio: ["ignore", "pipe", "pipe"],
	});
	const exited = new Promise<number | null>((resolve) => child.once("exit", resolve));
	let out = "";
	let err = "";
	child.stderr.on("data", (chunk: Buffer) => {
		err += chunk.toString();
	});
	const pid = await new Promise<number>((resolve, reject) => {
		child.stdout.on("data", (chunk: Buffer) => {
			out += chunk.toString();
			const found = /^pid (\d+)$/m.exec(out);
			if (found !== null) resolve(Number(found[1]));
		});
		child.once("exit", (code) => reject(new Error(`the bench exited with ${code} before its server ran:\n${err}`)));
	});
	return { child, exited, pid, stderr: () => err };
}

describe("a launched server", () => {
	it("is stopped when the bench ends on an uncaught error", { timeout: 60_000 }, async () => {
		const { exited, pid, stderr } = await bench(
			benchScript(join(root, "pi"), 'throw new Error("the bench failed");'),
		);
		assert.equal(await exited, 1);
		assert.match(stderr(), /the bench failed/);
		await eventually(
			() => alive(pid),
			(living) => !living,
			20_000,
		);
	});

	it("is stopped when the bench gets SIGTERM, which then exits 143", { timeout: 60_000 }, async () => {
		const { child, exited, pid } = await bench(benchScript(join(root, "pi"), "setInterval(() => {}, 60_000);"));
		assert.ok(alive(pid));
		child.kill("SIGTERM");
		assert.equal(await exited, 143);
		await eventually(
			() => alive(pid),
			(living) => !living,
			20_000,
		);
	});

	it("is stopped by withServer when its function throws", { timeout: 60_000 }, async () => {
		const server = await launchTracked(COMMAND, join(root, "pi"), ENV);
		await assert.rejects(
			withServer(server, async () => {
				throw new Error("the phase failed");
			}),
			/the phase failed/,
		);
		assert.equal(alive(server.pid), false);
	});
});
