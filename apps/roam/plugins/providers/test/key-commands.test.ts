// A key value's command (`key-commands.ts`) on this machine: its output trimmed is the key, run once per call (a
// counter file), in the server user's home folder; a failing exit, an empty output and a command that can't start give
// no key, said without the command or its output; the request's signal kills a running command.

import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { runKeyCommand } from "../key-commands.ts";

describe("a key command", { skip: process.platform === "win32" }, () => {
	let folder: string;
	const never = new AbortController().signal;

	beforeEach(async () => {
		folder = await mkdtemp(join(tmpdir(), "pi-roam-key-command-"));
	});

	afterEach(async () => {
		await rm(folder, { recursive: true, force: true });
	});

	it("gives its output trimmed, run once per call, in the home folder", async () => {
		const counter = join(folder, "runs");
		const command = `echo x >> '${counter}'; printf '  sk-key\\n'; pwd >&2`;
		assert.deepEqual(await runKeyCommand(command, never), { kind: "value", value: "sk-key" });
		assert.deepEqual(await runKeyCommand(command, never), { kind: "value", value: "sk-key" });
		assert.equal((await readFile(counter, "utf8")).split("\n").filter(Boolean).length, 2);
		assert.deepEqual(await runKeyCommand("pwd", never), { kind: "value", value: homedir() });
	});

	it("gives no key on a failing exit, an empty output or a missing program, saying neither command nor output", async () => {
		assert.deepEqual(await runKeyCommand("echo sk-secret; exit 3", never), {
			kind: "failed",
			why: { kind: "exit", code: 3 },
		});
		assert.deepEqual(await runKeyCommand("printf '  '", never), { kind: "failed", why: { kind: "empty" } });
		const missing = await runKeyCommand("/nonexistent/program", never);
		assert.equal(missing.kind, "failed");
	});

	it("is killed when the request's signal ends", async () => {
		const stop = new AbortController();
		const run = runKeyCommand("sleep 30", stop.signal);
		stop.abort();
		assert.deepEqual(await run, { kind: "stopped" });
	});
});
