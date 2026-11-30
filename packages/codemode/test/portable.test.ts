import { afterEach, describe, expect, it, vi } from "vitest";
import { fuelOfBudget } from "../src/limits.ts";
import {
	type CodemodeDelivery,
	type CodemodeRemote,
	DEFAULT_INTERRUPT_BUDGET,
	InlineCodemodeSandbox,
	loadCodemodeWasm,
	RemoteCodemodeSandbox,
	serveCodemodeStep,
} from "../src/portable.ts";
import { savedRun } from "../src/run.ts";
import { inProcessRemote } from "./remote-support.ts";

const wasm = loadCodemodeWasm();
const scope = { tools: [{ name: "ask" }] };

afterEach(() => {
	vi.restoreAllMocks();
});

describe("interruptBudget", () => {
	it("counts about 50000 units per second of computing, on the client and as a remote's cap", async () => {
		const { remote } = inProcessRemote({ maxInterruptBudget: DEFAULT_INTERRUPT_BUDGET / 100 });
		for (const sandbox of [
			new InlineCodemodeSandbox({ wasm, interruptBudget: DEFAULT_INTERRUPT_BUDGET / 100 }),
			new RemoteCodemodeSandbox({ remote: () => remote }),
		]) {
			expect(await sandbox.execute("while (true) {}")).toMatchObject({
				ok: false,
				error: { kind: "timeout", message: expect.stringContaining("(about 0.02 s of computation)") },
			});
		}
	});
});

describe("InlineCodemodeSandbox", () => {
	it("stops a long built-in call at the budget's end", async () => {
		const sandbox = new InlineCodemodeSandbox({ wasm, interruptBudget: 5000 });
		const started = performance.now();
		// One sort of 3e6 numbers by their strings computes for seconds.
		const result = await sandbox.execute(
			"const a = Array.from({ length: 3e6 }, (_, i) => (i * 7919) % 1000003); a.sort(); return a[0];",
			{ timeoutMs: Number.POSITIVE_INFINITY },
		);
		expect(result).toMatchObject({ ok: false, error: { kind: "timeout" } });
		expect(performance.now() - started).toBeLessThan(2000);
	});

	it("yields to the event loop between steps without a zero timeout, which Node clamps to 1 ms", async () => {
		const timeout = vi.spyOn(globalThis, "setTimeout");
		const sandbox = new InlineCodemodeSandbox({ wasm, tools: [{ name: "tick", execute: () => 1 }] });
		// Steps that each end at once on a tool that answers at once: the driver yields between them every 10 ms.
		const result = await sandbox.execute(
			"const end = Date.now() + 30; let n = 0; while (Date.now() < end) { await tools.tick(); n++; } return n;",
			{ timeoutMs: Number.POSITIVE_INFINITY },
		);
		expect(result).toMatchObject({ ok: true });
		expect(timeout.mock.calls.filter(([, delay]) => !delay)).toEqual([]);
	});
});

describe("RemoteCodemodeSandbox", () => {
	it("fails clearly against a remote of another version, in either direction", async () => {
		const mismatch = expect.stringContaining("different pi-codemode versions");
		// A 1.7.0 remote answers with messages of its own protocol, and has no steps.
		const old: CodemodeRemote = {
			execute: async (_request, exchange) => {
				await exchange([{ type: "failure", error: { kind: "sandbox", message: "no data" } }] as never);
			},
		};
		const client = new RemoteCodemodeSandbox({ remote: () => old });
		expect(await client.execute("return 1")).toMatchObject({
			ok: false,
			error: { kind: "sandbox", message: mismatch },
		});
		const run = await client.begin("return 1", scope);
		await run.advance();
		expect(run.result).toMatchObject({ ok: false, error: { kind: "sandbox", message: mismatch } });
		// A remote refuses a request of another protocol.
		const { remote } = inProcessRemote();
		const request = { protocol: 0, start: { kind: "begin", code: "return 1" }, scope, limits: {} } as const;
		await expect(remote.execute(request, async () => null)).rejects.toThrow("different pi-codemode versions");
		await expect(remote.step?.({ ...request, settled: [] })).rejects.toThrow("different pi-codemode versions");
	});

	it("batches output instead of making one exchange per line", async () => {
		const { remote, exchanges } = inProcessRemote();
		const sandbox = new RemoteCodemodeSandbox({ remote: () => remote, tools: [{ name: "tick", execute: () => 1 }] });
		const result = await sandbox.execute(
			"for (let i = 0; i < 5000; i++) console.log(i); await tools.tick(); text('after'); return 'ok'",
		);
		expect(result).toMatchObject({ ok: true, value: "ok" });
		expect(result.output).toHaveLength(5001);
		expect(result.output[4999]).toEqual({ type: "text", text: "4999", console: true });
		expect(result.output.at(-1)).toEqual({ type: "text", text: "after" });
		// The start, five batches of 1,000 lines on their own, the call, then the last line with the result.
		expect(exchanges).toEqual([1, 1000, 1000, 1000, 1000, 1000, 1, 2]);
	});

	it("caps the CPU budget and memory at the remote's limits", async () => {
		const { remote } = inProcessRemote({ maxInterruptBudget: 1000, maxMemoryLimitBytes: 8 * 1024 * 1024 });
		const sandbox = new RemoteCodemodeSandbox({ remote: () => remote, interruptBudget: 1e8 });
		expect(await sandbox.execute("while (true) {}")).toMatchObject({
			ok: false,
			error: {
				kind: "timeout",
				message: expect.stringContaining("The script used its CPU budget (about 0.02 s of computation)"),
			},
		});
		const memory = await sandbox.execute(
			"const parts = []; for (;;) parts.push('x'.repeat(1 << 20) + parts.length);",
		);
		expect(memory).toMatchObject({ ok: false });
		expect(JSON.stringify(memory)).toContain("out of memory");
	});

	it("tells the remote to stop when the caller aborts", async () => {
		const { remote, served } = inProcessRemote();
		let started: () => void = () => {};
		const call = new Promise<void>((resolve) => {
			started = resolve;
		});
		const sandbox = new RemoteCodemodeSandbox({
			remote: () => remote,
			tools: [
				{
					name: "hang",
					execute: () => {
						started();
						return new Promise(() => {});
					},
				},
			],
		});
		const controller = new AbortController();
		const pending = sandbox.execute("await tools.hang(); return 'never'", { signal: controller.signal });
		await call;
		controller.abort();
		expect(await pending).toMatchObject({ ok: false, error: { kind: "aborted" } });
		// The remote's pending exchange is answered with "stop", so its VM is disposed and execute() returns.
		await Promise.all(served);
	});

	it("begins a run again when the remote refuses its snapshot in the middle of it, from the host's deliveries", async () => {
		// A remote redeployed with a newer djs: from `refuseFrom` on, every snapshot it gets is one it cannot load.
		let refuse = false;
		const remote: CodemodeRemote = {
			execute: () => Promise.reject(new Error("only steps")),
			step: async (request) => {
				const copy = structuredClone(request);
				if (refuse && copy.start.kind === "resume" && copy.start.rerun === undefined) {
					const saved = copy.start.saved as unknown as { snapshot: string };
					saved.snapshot = btoa("not a snapshot");
				}
				return structuredClone(await serveCodemodeStep(copy, { wasm, maxInterruptBudget: 1e8 }));
			},
		};
		const sandbox = new RemoteCodemodeSandbox({ remote: () => remote });
		const scope = { tools: [{ name: "ask" }] };
		const stored: CodemodeDelivery[] = [];
		const first = await sandbox.begin("return [await tools.ask(1), await tools.ask(2), await tools.ask(3)];", scope);
		await first.advance();
		first.settle(first.calls[0]!.id, { ok: true, value: "a" });
		await first.advance();
		const save = await first.save();
		stored.push(...save.deliveries);
		const run = await sandbox.resume(scope, save.saved, async () => stored);
		run.settle(run.calls[0]!.id, { ok: true, value: "b" });
		await run.advance();
		stored.push(...(await run.save()).deliveries);
		refuse = true;
		run.settle(run.calls[0]!.id, { ok: true, value: "c" });
		await run.advance();
		expect(run.result).toMatchObject({ ok: true, value: ["a", "b", "c"] });
	});

	it("names the remote's cap of one step when that ran out, not the run's budget", async () => {
		const { remote } = inProcessRemote({ maxInterruptBudget: 1000 });
		const sandbox = new RemoteCodemodeSandbox({ remote: () => remote, interruptBudget: 1e8 });
		const run = await sandbox.begin("for (let i = 0; i < 1e6; i++); await tools.ask(); for (;;) {}", scope);
		await run.advance();
		// Enough fuel before the wait that the cap plus it would read as more.
		expect(savedRun((await run.save()).saved).fuelUsed).toBeGreaterThan(fuelOfBudget(100));
		run.settle(run.calls[0]!.id, { ok: true, value: 1 });
		await run.advance();
		expect(run.result).toMatchObject({
			ok: false,
			error: { kind: "timeout", message: expect.stringContaining("(about 0.02 s of computation)") },
		});
	});

	it("resumes a saved run without a step: the saved run lists its calls", async () => {
		const { remote, steps } = inProcessRemote();
		const sandbox = new RemoteCodemodeSandbox({ remote: () => remote });
		const run = await sandbox.begin("text('before'); return await tools.ask(1);", scope);
		await run.advance();
		const { saved } = await run.save();
		const stepped = steps.count;
		const resumed = await sandbox.resume(scope, saved);
		expect(steps.count).toBe(stepped);
		expect(resumed.calls).toEqual(run.calls);
		expect(resumed.output).toEqual([{ type: "text", text: "before" }]);
		resumed.settle(resumed.calls[0]!.id, { ok: true, value: "x" });
		await resumed.advance();
		expect(resumed.result).toMatchObject({ ok: true, value: "x" });
	});

	it("reports a failing or vanishing remote as a sandbox error", async () => {
		const reset = () => Promise.reject(new Error("object reset"));
		const failing = new RemoteCodemodeSandbox({ remote: () => ({ execute: reset, step: reset }) });
		expect(await failing.execute("return 1")).toMatchObject({
			ok: false,
			error: { kind: "sandbox", message: "Remote sandbox failed: object reset" },
		});
		// A run the client drives ends the same way when its step fails.
		const run = await failing.begin("return 1", { tools: [], globals: [], store: {} });
		await run.advance();
		expect(run.result).toMatchObject({
			ok: false,
			error: { kind: "sandbox", message: "Remote sandbox failed: object reset" },
		});

		const silent = new RemoteCodemodeSandbox({
			remote: () => ({ execute: () => Promise.resolve(), step: () => Promise.reject(new Error("unused")) }),
		});
		expect(await silent.execute("return 1")).toMatchObject({
			ok: false,
			error: { kind: "sandbox", message: "Remote sandbox returned before the script settled" },
		});

		const unreachable = new RemoteCodemodeSandbox({
			remote: () => {
				throw new Error("no binding");
			},
		});
		expect(await unreachable.execute("return 1")).toMatchObject({
			ok: false,
			error: { kind: "sandbox", message: "Remote sandbox failed: no binding" },
		});
	});
});
