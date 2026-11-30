import { execFile, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CodemodeSandbox } from "../src/index.ts";

afterEach(() => {
	vi.restoreAllMocks();
});

/** A sort of 3e6 numbers by their strings: one built-in call that runs for many seconds. */
const LONG_SORT = "const a = Array.from({ length: 3e6 }, (_, i) => (i * 7919) % 1000003); a.sort(); return a[0];";

describe("a run's worker", () => {
	it("stops a long built-in at the deadline and keeps the host's thread free meanwhile", async () => {
		const sandbox = new CodemodeSandbox({ timeoutMs: 500, memoryLimitBytes: 256 * 1024 * 1024 });
		let last = performance.now();
		let longestGap = 0;
		const timer = setInterval(() => {
			const now = performance.now();
			longestGap = Math.max(longestGap, now - last);
			last = now;
		}, 5);
		const started = performance.now();
		try {
			expect(await sandbox.execute(LONG_SORT)).toMatchObject({ ok: false, error: { kind: "timeout" } });
			expect(performance.now() - started).toBeLessThan(2000);
			expect(longestGap).toBeLessThan(200);
		} finally {
			clearInterval(timer);
			await sandbox.close();
		}
	});

	it("exits once the run ended, and reports it to the admission hooks", async () => {
		const exits: Promise<void>[] = [];
		const releaseWorker = vi.fn();
		const acquireWorker = vi.fn(() => releaseWorker);
		const sandbox = new CodemodeSandbox({ acquireWorker, onWorkerStarted: (exited) => void exits.push(exited) });
		const scope = { tools: [], globals: [], store: {} };
		try {
			expect(await sandbox.execute("return 1")).toMatchObject({ ok: true, value: 1 });
			const run = await sandbox.begin("return 2", scope);
			await run.advance();
			expect(run.result).toMatchObject({ ok: true, value: 2 });
			expect(exits).toHaveLength(2);
			await Promise.all(exits);
			expect(acquireWorker).toHaveBeenCalledTimes(2);
			expect(releaseWorker).toHaveBeenCalledTimes(2);
		} finally {
			await sandbox.close();
		}
	});

	it("ends a run whose step was aborted: its worker goes", async () => {
		let exited: Promise<void> | undefined;
		const sandbox = new CodemodeSandbox({
			onWorkerStarted: (promise) => {
				exited = promise;
			},
		});
		const run = await sandbox.begin("while (true) {}", { tools: [], globals: [], store: {} });
		const controller = new AbortController();
		setTimeout(() => controller.abort(new Error("stop")), 50);
		await expect(run.advance(controller.signal)).rejects.toThrow("stop");
		expect(run.result).toMatchObject({ ok: false, error: { kind: "aborted" } });
		await expect(run.save()).rejects.toThrow("The script has ended");
		await exited;
	});

	it("rejects a request while another is in flight, instead of hanging", async () => {
		const sandbox = new CodemodeSandbox();
		try {
			const run = await sandbox.begin("return 1", { tools: [], globals: [], store: {} });
			const step = run.advance();
			await expect(run.save()).rejects.toThrow("in flight");
			await expect(run.advance()).rejects.toThrow("in flight");
			await step;
			expect(run.result).toMatchObject({ ok: true, value: 1 });
		} finally {
			await sandbox.close();
		}
	});

	it("does not start a worker when admission is denied", async () => {
		const onWorkerStarted = vi.fn();
		const sandbox = new CodemodeSandbox({
			acquireWorker: () => {
				throw new Error("worker capacity exhausted");
			},
			onWorkerStarted,
		});
		try {
			expect(await sandbox.execute("while (true) {}")).toMatchObject({
				ok: false,
				error: { kind: "sandbox", message: "Failed to start the VM: worker capacity exhausted" },
			});
			expect(onWorkerStarted).not.toHaveBeenCalled();
		} finally {
			await sandbox.close();
		}
	});

	it("releases admission when the worker cannot be constructed", async () => {
		const releaseWorker = vi.fn();
		const sandbox = new CodemodeSandbox({
			acquireWorker: () => releaseWorker,
			workerUrl: new URL("https://invalid.example/worker.js"),
		});
		try {
			expect(await sandbox.execute("return 1")).toMatchObject({
				ok: false,
				error: { kind: "sandbox", message: expect.stringContaining("Failed to start worker:") },
			});
			expect(releaseWorker).toHaveBeenCalledTimes(1);
		} finally {
			await sandbox.close();
		}
	});

	it("does not acquire admission when the module does not load", async () => {
		const acquireWorker = vi.fn(() => vi.fn());
		const sandbox = new CodemodeSandbox({ acquireWorker, wasm: Promise.reject(new Error("wasm unavailable")) });
		try {
			expect(await sandbox.execute("return 1")).toMatchObject({
				ok: false,
				error: { kind: "sandbox", message: "Failed to start the VM: wasm unavailable" },
			});
			expect(acquireWorker).not.toHaveBeenCalled();
		} finally {
			await sandbox.close();
		}
	});

	it("terminates the worker when onWorkerStarted throws", async () => {
		let exited: Promise<void> | undefined;
		const releaseWorker = vi.fn();
		const sandbox = new CodemodeSandbox({
			acquireWorker: () => releaseWorker,
			onWorkerStarted: (promise) => {
				exited = promise;
				throw new Error("lifetime hook failed");
			},
		});
		try {
			expect(await sandbox.execute("while (true) {}")).toMatchObject({
				ok: false,
				error: { kind: "sandbox", message: "Failed to start the VM: lifetime hook failed" },
			});
			await exited;
			expect(releaseWorker).toHaveBeenCalledTimes(1);
		} finally {
			await sandbox.close();
		}
	});
});

describe("the worker entry", () => {
	it("accepts a worker path string", async () => {
		const sandbox = new CodemodeSandbox({
			workerUrl: fileURLToPath(new URL("../src/runtime/worker.ts", import.meta.url)),
		});
		try {
			expect(await sandbox.execute("return 1")).toMatchObject({ ok: true, value: 1 });
		} finally {
			await sandbox.close();
		}
	});

	it("reports a missing worker file as a sandbox error", async () => {
		const sandbox = new CodemodeSandbox({ workerUrl: new URL("./does-not-exist.js", import.meta.url) });
		try {
			expect(await sandbox.execute("return 1")).toMatchObject({ ok: false, error: { kind: "sandbox" } });
		} finally {
			await sandbox.close();
		}
	});

	// #10725: Node 24/26 `--watch` posts dependency reports on the worker channel.
	it("ignores Node --watch notifications from the worker", async () => {
		const sandbox = new CodemodeSandbox({ workerUrl: new URL("./fixtures/raw-worker.ts", import.meta.url) });
		try {
			expect(await sandbox.execute("return 1")).toMatchObject({ ok: true, value: 42 });
		} finally {
			await sandbox.close();
		}
	});
});

const runtimes = [
	{ name: "Node", command: process.execPath, available: true },
	{ name: "Bun", command: "bun", available: spawnSync("bun", ["--version"], { timeout: 5000 }).status === 0 },
];

// Each case is a process of its own, mostly waiting: they run at once.
describe.concurrent.each(runtimes)("$name process lifetime", ({ name, command, available }) => {
	// #10748: prompt cancellation inside a long built-in, and on Node prompt process exit, with a real worker.
	it.skipIf(!available).each(["abort", "timeout", "close"] as const)(
		name === "Node" ? "exits promptly after %s inside a long built-in" : "settles %s promptly inside a long built-in",
		async (how) => {
			const fixture = fileURLToPath(new URL("./fixtures/worker-process-exit.ts", import.meta.url));
			const { stdout } = await promisify(execFile)(command, [fixture, how], { timeout: 20000 });
			const lines = stdout.trim().split(/\r?\n/);
			expect(lines).toHaveLength(2);
			const result = JSON.parse(lines[0]!) as { type: string; kind: string; elapsedMs: number };
			const exit = JSON.parse(lines[1]!) as { type: string; elapsedMs: number };
			expect(result).toMatchObject({ type: "result", kind: how === "timeout" ? "timeout" : "aborted" });
			expect(exit.type).toBe("exit");
			expect(result.elapsedMs).toBeLessThan(3000);
			if (name === "Node") expect(exit.elapsedMs - result.elapsedMs).toBeLessThan(1000);
		},
		25000,
	);
});
