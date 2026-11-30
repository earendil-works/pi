import { beforeEach, describe, expect, it } from "vitest";
import {
	CodemodeSandbox,
	type CodemodeSandboxBase,
	type CodemodeSaved,
	type CodemodeScope,
	InlineCodemodeSandbox,
	loadCodemodeWasm,
	RemoteCodemodeSandbox,
} from "../src/index.ts";
import { fuelOfBudget } from "../src/limits.ts";
import { asSaved, savedRun } from "../src/run.ts";
import { inProcessRemote } from "./remote-support.ts";

const wasm = await loadCodemodeWasm();
const scope: CodemodeScope = { tools: [{ name: "ask" }] };

/** Runs the host drives, in a worker, on the calling thread, or step by step on an in-process remote. */
const BACKENDS: Record<string, (options: { interruptBudget?: number }) => CodemodeSandboxBase> = {
	worker: (options) => new CodemodeSandbox({ wasm, ...options }),
	inline: (options) => new InlineCodemodeSandbox({ wasm, ...options }),
	remote: (options) => {
		const { remote } = inProcessRemote({ maxInterruptBudget: 1e8 });
		return new RemoteCodemodeSandbox({ ...options, remote: () => remote });
	},
};
let backend = "worker";
const sandboxOf = (options: { interruptBudget?: number } = {}) => BACKENDS[backend]!(options);

describe.each(Object.keys(BACKENDS))("%s backend", (name) => {
	beforeEach(() => {
		backend = name;
	});

	describe("runs the host drives", () => {
		it("passes values as JSON, ends the script at exit(), and bounds a runaway step", async () => {
			const sandbox = sandboxOf({ interruptBudget: 2500 });
			const vm = await sandbox.begin(
				`const r = await tools.ask({ when: new Date(0), m: new Map([[1, 2]]) });
				try { exit(); } catch { store("caught", true); }
				text("unreachable");`,
				scope,
			);
			await vm.advance();
			expect(vm.calls.map((call) => call.args)).toEqual([{ when: "1970-01-01T00:00:00.000Z", m: {} }]);
			vm.settle(vm.calls[0]!.id, { ok: true, value: "x" });
			await vm.advance();
			expect(vm.result).toMatchObject({
				ok: true,
				value: undefined,
				output: [],
				storeWrites: { set: {}, delete: [] },
			});
			vm.dispose();

			const spin = await sandbox.begin("while (true) {}", scope);
			let ticks = 0;
			const timer = setInterval(() => ticks++, 1);
			await spin.advance();
			clearInterval(timer);
			expect(spin.result).toMatchObject({
				ok: false,
				error: {
					kind: "timeout",
					message: expect.stringMatching(/^The script used its CPU budget \(about 0\.05 s of computation\)/),
				},
			});
			// The event loop ran while the script computed.
			expect(ticks).toBeGreaterThan(0);
			spin.dispose();
		});

		it("lists the calls a script no longer awaits when it ends", async () => {
			const vm = await sandboxOf().begin("tools.ask({}); return 'early';", scope);
			await vm.advance();
			expect(vm.result).toMatchObject({ ok: true, value: "early" });
			expect(vm.dropped).toMatchObject([{ target: "tool", name: "ask", args: {} }]);
			vm.dispose();
		});

		it("saves strict JSON: an open call without an argument has no `args`", async () => {
			const sandbox = sandboxOf();
			const vm = await sandbox.begin("return await tools.ask();", scope);
			await vm.advance();
			const { saved } = await vm.save();
			vm.dispose();
			expect(Object.keys(savedRun(saved).calls[0]!)).toEqual(["id", "target", "name"]);
			const resumed = await sandbox.resume(scope, saved);
			expect(resumed.calls).toEqual([{ id: 1, target: "tool", name: "ask", args: undefined }]);
			resumed.dispose();
		});

		it("refuses a run saved in another format", async () => {
			const sandbox = sandboxOf();
			const vm = await sandbox.begin("return await tools.ask({});", scope);
			await vm.advance();
			const { saved } = await vm.save();
			vm.dispose();
			const other = { ...(saved as unknown as Record<string, unknown>), v: 2 } as unknown as CodemodeSaved;
			await expect(sandbox.resume(scope, other)).rejects.toThrow("saved by another pi-codemode version (format 2");
		});

		it("continues a saved run in a new VM, with its output, store writes, and fuel", async () => {
			const sandbox = sandboxOf({ interruptBudget: 100_000 });
			const vm = await sandbox.begin(
				`text("before"); store("k", 1); for (let i = 0; i < 1e5; i++); return await tools.ask({});`,
				scope,
			);
			await vm.advance();
			const { saved } = await vm.save();
			vm.dispose();
			expect(savedRun(saved)).toMatchObject({
				output: [{ type: "text", text: "before" }],
				writes: { set: { k: 1 }, delete: [] },
			});
			const used = savedRun(saved).fuelUsed;
			expect(used).toBeGreaterThan(0);
			// A budget of exactly what the run used before the save.
			const resumed = await sandboxOf({ interruptBudget: used / fuelOfBudget(1) }).resume(scope, saved);
			resumed.settle(resumed.calls[0]!.id, { ok: true, value: "answer" });
			await resumed.advance();
			// The fuel used before the save counts: the resumed run has none left.
			expect(resumed.result).toMatchObject({ ok: false, error: { kind: "timeout" } });
			resumed.dispose();
		});

		it("begins the script again from its results when its snapshot does not load", async () => {
			const sandbox = sandboxOf();
			const code = `text("start " + Math.random().toFixed(6));
				const a = await tools.ask({ n: 1 });
				store("a", a);
				const b = await tools.ask({ n: 2, a, at: Date.now() }).catch((e) => "failed " + e.message + " " + e.code);
				text("got " + b);
				const u = await tools.ask(undefined);
				return [a, b, u, await tools.ask({ n: 3 })];`;
			const json = <T>(value: T): T => JSON.parse(JSON.stringify(value));
			const vm = await sandbox.begin(code, scope);
			await vm.advance();
			vm.settle(vm.calls[0]!.id, { ok: true, value: "A" });
			await vm.advance();
			// One save, a resume, a second save: the results applied before and after the load all count. Everything
			// a save writes goes through JSON, as a host stores it.
			const first = json(await vm.save());
			vm.dispose();
			expect(first.deliveries.map((delivery) => delivery.outcome)).toEqual([{ ok: true, value: "A" }]);
			const middle = await sandbox.resume(scope, first.saved);
			middle.settle(middle.calls[0]!.id, { ok: false, message: "B", properties: { code: 7 } });
			await middle.advance();
			middle.settle(middle.calls[0]!.id, { ok: true, value: "U" });
			await middle.advance();
			const second = json(await middle.save());
			const open = middle.calls;
			middle.dispose();
			// Each save has the results since the one before.
			expect(second.deliveries.map((delivery) => delivery.outcome.ok)).toEqual([false, true]);
			expect(second.deliveries[1]).toMatchObject({ target: "tool", name: "ask", outcome: { ok: true, value: "U" } });
			const deliveries = [...first.deliveries, ...second.deliveries];

			// A newer djs refuses the snapshot: the script runs again from its results, to where it was.
			const refused = asSaved({ ...savedRun(second.saved), snapshot: btoa("not a snapshot") });
			const rerun = await sandbox.resume(scope, refused, async () => deliveries);
			expect(rerun.calls).toEqual(open);
			expect(rerun.output).toEqual(savedRun(second.saved).output);
			rerun.settle(rerun.calls[0]!.id, { ok: true, value: "C" });
			await rerun.advance();
			expect(rerun.result).toMatchObject({
				ok: true,
				value: ["A", "failed B 7", "U", "C"],
				storeWrites: { set: { a: "A" } },
			});
			rerun.dispose();

			// Without the deliveries the run ends with an error that says why (a remote learns it at its first step).
			const lost = await sandbox.resume(scope, refused);
			await lost.advance();
			expect(lost.result).toMatchObject({ ok: false, error: { kind: "sandbox" } });
			expect(JSON.stringify(lost.result)).toContain("does not load in this version of djs");
			lost.dispose();

			// A script that takes another path when run again ends with an error instead of making other calls.
			const other = asSaved({ ...savedRun(refused), code: code.replace("n: 2", "n: 22") });
			const diverged = await sandbox.resume(scope, other, async () => deliveries);
			await diverged.advance();
			expect(diverged.result).toMatchObject({ ok: false, error: { kind: "sandbox" } });
			expect(JSON.stringify(diverged.result)).toContain("running the script again from its results failed");
			diverged.dispose();
		});

		it("keeps the host's clock and entropy in runs that are not saved", async () => {
			const sandbox = sandboxOf();
			if (backend === "remote") return;
			const result = await sandbox.execute(
				"const t = Date.now(); let x = 0; for (let i = 0; i < 3e6; i++) x += i; return [t, Date.now()];",
			);
			expect(result.ok).toBe(true);
			const [before, after] = (result as { value: number[] }).value;
			expect(Math.abs(before! - Date.now())).toBeLessThan(10_000);
			expect(after!).toBeGreaterThanOrEqual(before!);
		});
	});

	describe("imports from virtual modules", () => {
		const modules: CodemodeScope = { modules: [{ specifier: "@mcp/github", tools: [{ name: "search-issues" }] }] };

		it("binds named and namespace imports to their tools, across a save and a resume", async () => {
			const sandbox = sandboxOf();
			const vm = await sandbox.begin(
				`import { search_issues as search } from "@mcp/github";
				import * as gh from "@mcp/github";
				const a = await search({ q: "a" });
				return [a, await gh.search_issues({ q: "b" }), gh.search_issues === search];`,
				modules,
			);
			await vm.advance();
			expect(vm.calls).toEqual([
				{ id: 1, target: "tool", name: "search-issues", module: "@mcp/github", args: { q: "a" } },
			]);
			vm.settle(vm.calls[0]!.id, { ok: true, value: "A" });
			await vm.advance();
			const { saved } = await vm.save();
			vm.dispose();
			const resumed = await sandbox.resume(modules, saved);
			expect(resumed.calls).toMatchObject([
				{ target: "tool", name: "search-issues", module: "@mcp/github", args: { q: "b" } },
			]);
			resumed.settle(resumed.calls[0]!.id, { ok: true, value: "B" });
			await resumed.advance();
			expect(resumed.result).toMatchObject({ ok: true, value: ["A", "B", true] });
			resumed.dispose();
		});

		it("routes calls by identity, also from a module whose specifier has `#` or starts with `tools.`", async () => {
			const odd: CodemodeScope = {
				tools: [{ name: "ask-me" }],
				globals: [{ name: "find", spread: true }],
				modules: [{ specifier: "tools.gh#v1", tools: [{ name: "search-issues" }] }],
			};
			const vm = await sandboxOf().begin(
				`import { search_issues as search } from "tools.gh#v1";
				return await Promise.all([search({ q: 1 }), tools.ask_me(2), find(3, undefined)]);`,
				odd,
			);
			await vm.advance();
			expect(vm.calls).toEqual([
				{ id: 1, target: "tool", name: "search-issues", module: "tools.gh#v1", args: { q: 1 } },
				{ id: 2, target: "tool", name: "ask-me", args: 2 },
				{ id: 3, target: "global", name: "find", args: [3, null] },
			]);
			vm.dispose();
		});

		it("reports an unknown module as a syntax error", async () => {
			const vm = await sandboxOf().begin(`import { x } from "@mcp/nope"; return x;`, modules);
			await vm.advance();
			expect(vm.result).toMatchObject({ ok: false, error: { kind: "script", name: "SyntaxError" } });
			expect(JSON.stringify(vm.result)).toContain("@mcp/nope");
			vm.dispose();
		});
	});

	describe("close()", () => {
		it("disposes the runs begin() and resume() made, and forgets those the host disposed", async () => {
			const sandbox = sandboxOf();
			// Private: the runs the sandbox holds until they are disposed.
			const runs = (sandbox as unknown as { runs: Set<unknown> }).runs;
			const kept = await sandbox.begin("return await tools.ask({})", scope);
			await kept.advance();
			const { saved } = await kept.save();
			const resumed = await sandbox.resume(scope, saved);
			const gone = await sandbox.begin("return 1", scope);
			gone.dispose();
			expect(runs.size).toBe(2);
			await sandbox.close();
			expect(runs.size).toBe(0);
			for (const run of [kept, resumed]) {
				expect(run.result).toMatchObject({ ok: false, error: { kind: "aborted" } });
				await run.advance();
				expect(run.calls).toEqual([]);
			}
			await expect(sandbox.begin("return 1", scope)).rejects.toThrow("Sandbox is closed");
		});
	});

	describe("the CPU budget", () => {
		it("does not count waiting on calls", async () => {
			const run = await sandboxOf().begin("await tools.ask({}); await tools.ask({});", scope);
			await run.advance();
			const before = savedRun((await run.save()).saved).fuelUsed;
			await new Promise((resolve) => setTimeout(resolve, 50));
			run.settle(run.calls[0]!.id, { ok: true, value: 1 });
			await run.advance();
			expect(savedRun((await run.save()).saved).fuelUsed - before).toBeLessThan(100_000);
			run.dispose();
		});

		it("counts a microtask spin, and the work of every step", async () => {
			const sandbox = sandboxOf({ interruptBudget: 1000 });
			const timeout = { ok: false, error: { kind: "timeout", message: expect.stringContaining("(about 0.02 s") } };
			const spin = await sandbox.begin("for (;;) await null;", scope);
			await spin.advance();
			expect(spin.result).toMatchObject(timeout);
			spin.dispose();
			// About 1 ms of work a step: the budget runs out after some 20 steps.
			const steps = await sandbox.begin("for (;;) { for (let i = 0; i < 1e5; i++); await tools.ask({}); }", scope);
			await steps.advance();
			let answered = 0;
			for (; steps.result === undefined; answered++) {
				steps.settle(steps.calls[0]!.id, { ok: true, value: 1 });
				await steps.advance();
			}
			expect(steps.result).toMatchObject(timeout);
			expect(answered).toBeGreaterThan(1);
			steps.dispose();
		});
	});
});

describe("the default CPU budget", () => {
	beforeEach(() => {
		// Fuel is the VM's count of its work, the same wherever it runs: one backend calibrates it.
		backend = "inline";
	});

	/** The fuel `work` uses before the script waits on its next call. */
	async function fuelOf(work: string): Promise<number> {
		const run = await sandboxOf().begin(`${work}\nawait tools.ask({});`, scope);
		await run.advance();
		// The work may call tools itself: answer them until the script waits on the last one.
		for (let i = 0; i < 2000 && run.calls.length > 0; i++) {
			const fuel = savedRun((await run.save()).saved).fuelUsed;
			const [call] = run.calls;
			run.settle(call!.id, { ok: true, value: { a: 1, b: "x".repeat(100) } });
			await run.advance();
			if (run.result !== undefined) {
				run.dispose();
				return fuel;
			}
		}
		const fuel = savedRun((await run.save()).saved).fuelUsed;
		run.dispose();
		return fuel;
	}

	it("lets heavy scripts use a small part of it", async () => {
		const sort = await fuelOf(
			"const a = Array.from({ length: 1e6 }, (_, i) => (i * 7919) % 1000003); a.sort((x, y) => x - y);",
		);
		const json = await fuelOf(
			"const t = JSON.stringify(Array.from({ length: 1e5 }, (_, i) => ({ i, s: 'item ' + i, t: [i, i + 1] }))); JSON.parse(t);",
		);
		const calls = await fuelOf("for (let i = 0; i < 1000; i++) await tools.ask({ i });");
		for (const used of [sort, json, calls]) expect(used).toBeLessThan(fuelOfBudget(3_000_000) / 100);
	});
});
