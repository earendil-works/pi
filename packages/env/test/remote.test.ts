import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT, withAbortSignal } from "@earendil-works/chord/context";
import { getOrThrow, type ShellOutputInfo } from "@earendil-works/pi-durable/env";
import { afterAll, describe, expect, it, vi } from "vitest";
import { Connection, type ConnectionOptions, nodePlatform } from "../src/connection.ts";
import { RemoteExecutionEnv } from "../src/remote-env.ts";
import { daemon } from "./daemon.ts";

const context = BACKGROUND_CONTEXT;
const connections: Connection[] = [];
const dirs: string[] = [];
afterAll(() => {
	for (const connection of connections) connection.close();
	for (const dir of dirs) rmSync(dir, { recursive: true, force: true, maxRetries: 50, retryDelay: 100 });
});

function environment(command: NonNullable<ConnectionOptions["command"]> = [daemon]): {
	env: RemoteExecutionEnv;
	connection: Connection;
} {
	const cwd = mkdtempSync(join(tmpdir(), "pi-env-remote-"));
	dirs.push(cwd);
	const connection = new Connection({ command });
	connections.push(connection);
	return { env: new RemoteExecutionEnv({ connection, id: "pi-env:test", cwd }), connection };
}

describe("RemoteExecutionEnv", () => {
	it("transfers only about a window of output a caller keeps, with exact counts", async () => {
		const { env } = environment();
		const total = 5_000_000;
		let delivered = 0;
		let skipped = 0;
		let tail = "";
		const result = await env.exec(
			["sh", "-c", `yes 0123456789abcdef | head -c ${total}`],
			{
				window: { maxBytes: 1000, maxLines: 20, minIntervalMs: 20, bytesPerSecond: 1_000_000 },
				onOutput: (text: string, _context, info: ShellOutputInfo) => {
					delivered += Buffer.byteLength(text);
					if (info.skipped) {
						skipped += info.skipped.bytes;
						tail = "";
					}
					tail += text;
				},
			},
			context,
		);
		expect(getOrThrow(result).exitCode).toBe(0);
		expect(delivered + skipped).toBe(total);
		expect(skipped).toBeGreaterThan(0);
		expect(delivered).toBeLessThan(total / 10);
		// After the last skip comes everything to the end, more than the window.
		const full = "0123456789abcdef\n".repeat(Math.ceil(total / 17)).slice(0, total);
		expect(full.endsWith(tail)).toBe(true);
		expect(tail.length > 1000 || tail.split("\n").length - 1 > 20).toBe(true);
	}, 60_000);

	it("aborts commands cancelled right after they are sent", async () => {
		const { env } = environment();
		const started = Date.now();
		for (let attempt = 0; attempt < 20; attempt++) {
			const controller = new AbortController();
			const running = env.exec(["sleep", "5"], undefined, withAbortSignal(controller.signal, context));
			if (attempt % 2 === 0) controller.abort();
			else setTimeout(() => controller.abort(), attempt % 5);
			const result = await running;
			expect(result.ok ? "ok" : result.error.code).toBe("aborted");
		}
		expect(Date.now() - started).toBeLessThan(10_000);
	}, 30_000);

	it("reports the remote system in Node's names", async () => {
		const { connection } = environment();
		const { platform, arch } = nodePlatform(await connection.info());
		expect(platform).toBe(process.platform);
		// CI runs the darwin-x64 release daemon on arm64 macOS through Rosetta, so it reports x64 to arm64 Node.
		const rosetta = process.platform === "darwin" && process.arch === "arm64" && arch === "x64";
		if (!rosetta) expect(arch).toBe(process.arch);
		expect(nodePlatform({ os: "windows", arch: "aarch64" })).toEqual({ platform: "win32", arch: "arm64" });
		expect(nodePlatform({ os: "macos", arch: "x86_64" })).toEqual({ platform: "darwin", arch: "x64" });
	});

	it("reports listFiles as not supported by daemons released before it", async () => {
		const { env } = environment();
		expect((await env.connection.info()).features).toContain("listFiles");
		const connection = new Connection({ command: [process.execPath, join(import.meta.dirname, "old-daemon.ts")] });
		connections.push(connection);
		const old = new RemoteExecutionEnv({ connection, id: "pi-env:old", cwd: env.cwd });
		const listed = await old.listFiles(".", undefined, context);
		expect(listed.ok ? "ok" : listed.error.code).toBe("not_supported");
	});

	it("reports flushDir as not supported by daemons released before it, and flushes a directory with a newer one", async () => {
		const { env } = environment();
		expect((await env.connection.info()).features).toContain("fsyncdir");
		expect(await env.flushDir(".", context)).toEqual({ ok: true, value: undefined });
		const connection = new Connection({ command: [process.execPath, join(import.meta.dirname, "old-daemon.ts")] });
		connections.push(connection);
		const old = new RemoteExecutionEnv({ connection, id: "pi-env:old", cwd: env.cwd });
		const flushed = await old.flushDir(".", context);
		expect(flushed.ok ? "ok" : flushed.error.code).toBe("not_supported");
	});

	it("answers flushDir with a FileError, never a rejection, when aborted or when the daemon cannot start", async () => {
		const { env } = environment();
		// The feature check runs inside the error handling, so a failure while asking is a FileError too.
		const aborted = await env.flushDir(".", withAbortSignal(AbortSignal.abort(), context));
		expect(aborted.ok ? "ok" : aborted.error.code).toBe("aborted");
		const connection = new Connection({ command: [join(tmpdir(), "no-such-pi-env-daemon")] });
		connections.push(connection);
		const missing = new RemoteExecutionEnv({ connection, id: "pi-env:missing", cwd: env.cwd });
		const failed = await missing.flushDir(".", context);
		expect(failed.ok).toBe(false);
	});

	it.skipIf(process.platform === "win32")("refuses a FIFO in flushDir at once instead of blocking on it", async () => {
		const { env } = environment();
		execFileSync("mkfifo", [join(env.cwd, "pipe")]);
		// Opening the path before checking its kind would block on a FIFO.
		const flushed = await env.flushDir("pipe", context);
		expect(flushed.ok ? "ok" : flushed.error.code).toBe("not_directory");
	});

	it("cancels a listing in the daemon", async () => {
		const { env, connection } = environment();
		for (let dir = 0; dir < 100; dir++) {
			mkdirSync(join(env.cwd, `d${dir}`));
			for (let file = 0; file < 100; file++) writeFileSync(join(env.cwd, `d${dir}`, `f${file}`), "");
		}
		// The cancel follows the request at once, bypassing the client's own abort check, so the daemon stops the walk.
		const controller = new AbortController();
		controller.abort();
		const cancelled = connection.request("listFiles", { path: env.cwd }, { signal: controller.signal });
		await expect(cancelled).rejects.toMatchObject({ code: "aborted" });
		const listed = getOrThrow(await env.listFiles(".", undefined, context));
		expect([listed.entries.length, listed.truncated]).toEqual([10_100, false]);
		const bounded = getOrThrow(await env.listFiles(".", { maxEntries: 5000 }, context));
		expect([bounded.entries.length, bounded.truncated]).toEqual([5000, true]);
		// Creating 10,000 files takes 5 s on Windows CI, now and then over 30 s; the listings take under 0.2 s.
	}, 120_000);

	it("times out a command that produces no output", async () => {
		const { env } = environment();
		const started = Date.now();
		const result = await env.exec(["sleep", "5"], { timeout: 0.3 }, context);
		expect(result.ok ? "ok" : result.error.code).toBe("timeout");
		expect(Date.now() - started).toBeLessThan(3000);
	});

	// #11613. Unix only, as for NodeExecutionEnv: the shell is `sh -c`, which Windows has as Git Bash at best.
	it.skipIf(process.platform === "win32")(
		"gives the exit code and run time of a command that exited before a timeout its background output reached",
		async () => {
			const { env } = environment();
			const ticker = `"${process.execPath}" -e "setInterval(() => console.log('tick'), 20)"`;
			const result = await env.exec(`${ticker} & sleep 0.2; exit 3`, { timeout: 1 }, context);
			expect(result).toMatchObject({ ok: false, error: { code: "timeout", exited: { exitCode: 3 } } });
			const afterMs = result.ok ? undefined : result.error.exited?.afterMs;
			// Below the sleep: the shell already runs while the daemon's spawn returns, and the clock starts after that.
			expect(afterMs).toBeGreaterThanOrEqual(100);
			expect(afterMs).toBeLessThan(1000);
		},
	);

	// #12704: Git Bash cuts quoted arguments after about 8 KB and splits unquoted ones at newlines.
	it("runs shell commands in full that Git Bash would cut or split as an argument", async () => {
		const { env } = environment();
		let output = "";
		const onOutput = (text: string) => {
			output += text;
		};
		const long = `printf 'START\\n'; # ${"a ".repeat(10_000)}\ntrue\nprintf '%s\\n' "\${PI_BASH_COMMAND-unset}" DONE`;
		expect(getOrThrow(await env.exec(long, { onOutput }, context)).exitCode).toBe(0);
		expect(output).toBe("START\nunset\nDONE\n");
		// Split at the newline, `bash -c true` would run with `$0` set to `false` and exit 0.
		expect(getOrThrow(await env.exec("true\nfalse", undefined, context)).exitCode).toBe(1);
	});

	// The daemon used to die on Connection.close()'s SIGTERM before killing its commands.
	it.skipIf(process.platform === "win32")("kills running commands when the connection closes", async () => {
		const { env, connection } = environment();
		const pid = Promise.withResolvers<number>();
		const running = env.exec(
			["sh", "-c", "echo $$; exec sleep 30"],
			{ onOutput: (text: string) => pid.resolve(Number.parseInt(text, 10)) },
			context,
		);
		const command = await pid.promise;
		connection.close();
		await running;
		const alive = () => {
			try {
				process.kill(command, 0);
				return true;
			} catch {
				return false;
			}
		};
		const deadline = Date.now() + 5000;
		while (alive() && Date.now() < deadline) await new Promise((done) => setTimeout(done, 50));
		expect(alive()).toBe(false);
	});

	it("fails requests on handles of a lost connection instead of reaching the new daemon", async () => {
		let starts = 0;
		const { env, connection } = environment(async () => {
			starts++;
			return [daemon];
		});
		getOrThrow(await env.writeFile("a.txt", "AAA", context));
		getOrThrow(await env.writeFile("b.txt", "BBB", context));
		const a = getOrThrow(await env.openBinaryReader("a.txt", undefined, context));
		const { pid } = await connection.info();
		process.kill(pid, "SIGKILL");
		await new Promise((done) => setTimeout(done, 300));
		// The new daemon numbers its handles from 1 again.
		const b = getOrThrow(await env.openBinaryReader("b.txt", undefined, context));
		// Counted, not told by its pid: Windows may give the new one the old one's.
		expect(starts).toBe(2);
		const stale = await a.read(0, 3, context);
		expect(stale.ok ? new TextDecoder().decode(stale.value) : stale.error.code).toBe("unknown");
		expect(new TextDecoder().decode(getOrThrow(await b.read(0, 3, context)))).toBe("BBB");
		await a.close(context);
		await b.close(context);
	});

	it("computes the command at each start and retries a start that failed", async () => {
		const cwd = mkdtempSync(join(tmpdir(), "pi-env-remote-"));
		dirs.push(cwd);
		let starts = 0;
		const connection = new Connection({
			command: async () => {
				starts++;
				if (starts === 1) throw new Error("ssh gpu-box failed: Network is unreachable");
				return [daemon];
			},
		});
		connections.push(connection);
		const env = new RemoteExecutionEnv({ connection, id: "pi-env:test", cwd });
		const offline = await env.readTextFile("missing.txt", context);
		expect(offline.ok ? "ok" : [offline.error.code, offline.error.message]).toEqual([
			"unknown",
			"ssh gpu-box failed: Network is unreachable",
		]);
		const command = await env.exec(["sh", "-c", "exit 0"], undefined, context);
		expect(command.ok ? command.value.exitCode : command.error.code).toBe(0);
		expect(starts).toBe(2);
	});

	it("writes and reads files larger than one transfer chunk in order", async () => {
		const { env } = environment();
		const content = new Uint8Array(3_500_017);
		for (let index = 0; index < content.length; index++) content[index] = (index * 7919) % 251;
		getOrThrow(await env.writeFile("big.bin", content, context));
		getOrThrow(await env.appendFile("big.bin", content, context));
		const read = getOrThrow(await env.readBinaryFile("big.bin", context));
		expect(read.length).toBe(content.length * 2);
		expect(Buffer.compare(Buffer.from(read.subarray(0, content.length)), Buffer.from(content))).toBe(0);
		expect(Buffer.compare(Buffer.from(read.subarray(content.length)), Buffer.from(content))).toBe(0);
		const reader = getOrThrow(await env.openBinaryReader("big.bin", undefined, context));
		const range = getOrThrow(await reader.read(1_000_003, 2_000_000, context));
		await reader.close(context);
		expect(Buffer.compare(Buffer.from(range), Buffer.from(read.subarray(1_000_003, 3_000_003)))).toBe(0);
	}, 60_000);
});

// ERNDL-2001: a large edit over a dropped connection used to leave the remote file truncated.
describe("RemoteExecutionEnv staged writes", () => {
	const before = "before\n";
	const large = new Uint8Array(3_500_017).fill(120);

	/** An environment with `big.txt` holding `before`; `onFirstChunk` runs as the chunk after the first is sent. */
	function staged(onFirstChunk: (connection: Connection) => Promise<void> | void) {
		const { env, connection } = environment();
		writeFileSync(join(env.cwd, "big.txt"), before);
		const request = connection.request.bind(connection);
		let first = true;
		vi.spyOn(connection, "request").mockImplementation(async (op, json, options) => {
			if ((op === "stageChunk" || op === "writeChunk") && first) {
				first = false;
				await onFirstChunk(connection);
			}
			return request(op, json, options);
		});
		return { env, file: join(env.cwd, "big.txt") };
	}

	it("leaves the file as it was when the connection is lost midway", async () => {
		const { env, file } = staged(async (connection) => {
			process.kill((await connection.info()).pid, "SIGKILL");
		});
		const written = await env.writeFile("big.txt", large, context);
		expect(written.ok ? "ok" : written.error.code).toBe("unknown");
		expect(readFileSync(file, "utf8")).toBe(before);
	});

	it("leaves the file as it was when the write is aborted midway", async () => {
		const controller = new AbortController();
		const { env, file } = staged(() => controller.abort());
		const written = await env.writeFile("big.txt", large, withAbortSignal(controller.signal, context));
		expect(written.ok ? "ok" : written.error.code).toBe("aborted");
		expect(readFileSync(file, "utf8")).toBe(before);
	});

	it("writes over the open file on a daemon without stagedWrite", async () => {
		const { env, connection } = environment();
		const info = connection.info.bind(connection);
		vi.spyOn(connection, "info").mockImplementation(async (signal) => {
			const { features, ...rest } = await info(signal);
			return { ...rest, features: features?.filter((feature) => feature !== "stagedWrite") };
		});
		const request = vi.spyOn(connection, "request");
		getOrThrow(await env.writeFile("big.txt", large, context));
		expect(request.mock.calls.some(([op]) => op === "writeChunk")).toBe(true);
		expect(request.mock.calls.some(([op]) => op === "stageChunk")).toBe(false);
		expect(Buffer.compare(readFileSync(join(env.cwd, "big.txt")), Buffer.from(large))).toBe(0);
	});

	it("refuses to commit an incomplete staged write and leaves the file as it was", async () => {
		const { env, connection } = environment();
		const file = join(env.cwd, "big.txt");
		writeFileSync(file, before);
		const opened = await connection.request(
			"write",
			{ path: file, append: false, stage: true, size: 10 },
			{ payload: new Uint8Array(5) },
		);
		const commit = connection.request("commit", { handle: opened.json.handle }, { session: opened.session });
		await expect(commit).rejects.toMatchObject({ code: "EINVAL" });
		expect(readFileSync(file, "utf8")).toBe(before);
	});
});
