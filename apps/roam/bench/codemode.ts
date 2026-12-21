// Code mode's numbers (ERNDL-1252), every number a metric of the result format (`support/result.ts`), in two parts.
// - Session workers of a launched `pi-roam server` (this checkout's source, or the release with `--release <dir>`),
//   with the bench plugin (`plugins/cmbench/`: pi-ai's faux model running the scripts the bench sends and checking
//   their results, a tool that parks until stopped, one that marks a call): idle with code mode installed and unused;
//   each worker's first script (it compiles the wasm and starts the first thread), send to its first call and send to
//   settled; later scripts, send to settled (a failed script fails the bench, it is never timed); settled after 1, 10,
//   50 and 100 scripts (measured once at 29 to 41 MiB against 20 idle, moving with no trend); one and three scripts
//   computing at once, and one and three waiting on a parked nested call, each settled while they run (a worker thread
//   with its VM each: no parking); another conversation's answer while three scripts compute, against one while none
//   does; settled once they ended.
// - In this process, Durable with code mode (`plugins/harness/codemode.ts`) on SQLite: a script that made 10 or 100
//   calls, cut off by a close in its next call (not safe to replay: it answers `interrupted`), from the reopen until
//   the script makes its next call live (the journal replayed).
// The settled rows (idle, after scripts, after the computing and waiting ones ended) carry the 55 MiB budget in a release
// run (`--release`; from source a worker reads near twice a release's: no budget), and such a run exits non-zero when a
// worker passed it: the budget is for settled memory. The rows while scripts compute or wait, and the peak, are figures
// without it: a script's thread is held only while it runs or waits.
// A quick run (`PI_ROAM_BENCH_QUICK=1`) starts 3 workers instead of 10 and times fewer scripts and replays. Its first line
// names the checkout's commit (and whether its tree is clean) and Node.
// Run from apps/roam, with Node 26, on an otherwise idle machine:
//   node --conditions=source --disable-warning=ExperimentalWarning bench/codemode.ts [--release <dir>]

import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { type Context, BACKGROUND_CONTEXT as context, obj, str, untilAborted } from "@earendil-works/pi-roam/v1";
import {
	createModels,
	createRegistry,
	defineExtension,
	fauxAssistantMessage,
	fauxProvider,
	fauxText,
	fauxToolCall,
	Harness,
} from "@earendil-works/pi-roam/v1/worker";
import { defineTool } from "@earendil-works/pi-roam/v1/worker/harness";
import { sessionCodemode, workerSandbox } from "../plugins/harness/codemode.ts";
import { COMMAND } from "../src/install.ts";
import { benchCommand, Fleet } from "./support/fleet.ts";
import { workerBudget } from "./support/memory.ts";
import { benchResults, failOverBudget } from "./support/result.ts";

const { release } = parseArgs({ options: { release: { type: "string" } } }).values;

/** Node's arguments that run `pi-roam`: the release installed in `--release`, else this checkout's source. */
const ROAM =
	release === undefined
		? COMMAND
		: [join(release, "install", "node_modules", "@earendil-works", "pi-roam", "dist", "pi-roam.js")];
/** The checkout's head commit, and whether its tree differs from it: the run's numbers are that commit's only if clean. */
const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
const head = `${git("rev-parse", "--short", "HEAD")} (${git("status", "--porcelain").length === 0 ? "clean" : "modified"})`;
console.log(
	`commit ${head}; Pi Roam from ${release === undefined ? "source" : `the release in ${release}`}, Node ${process.versions.node}`,
);

const results = benchResults("codemode");

/** How many workers the worker rows start, later scripts they time, and replays of each size. */
const WORKERS = results.runs(10, 3);
const LATER = results.runs(20, 10);
const REPLAYS = results.runs(10, 3);

/** The worker rows' budget: 55 MiB in a release run, none from source (`workerBudget`). */
const BUDGET = workerBudget(release);

/** The bench plugin. */
const CMBENCH = { name: "cmbench", dir: fileURLToPath(new URL("./plugins/cmbench/", import.meta.url)) };

/** The scripts the "after n scripts" rows read after, in all. */
const AFTER = [10, 50, 100] as const;

/** The worker rows on one fleet of `WORKERS` workers. */
async function workers(): Promise<void> {
	const root = await mkdtemp(join(tmpdir(), "pi-roam-bench-codemode-"));
	try {
		const fleet = await Fleet.start(ROAM, join(root, "fleet"), CMBENCH, process.env, WORKERS);
		await fleet.run(async () => {
			const script = async () => {
				const began = performance.now();
				await benchCommand(fleet.dataDir, "cmbench.script");
				return performance.now() - began;
			};
			results.memory("worker, idle, code mode installed and unused", await fleet.settled(), BUDGET);
			// Each worker's first script: the wasm compiled, its first thread and VM started.
			const firsts = (await benchCommand(fleet.dataDir, "cmbench.first")) as { call: number; settled: number }[];
			results.time(
				"a worker's first script, send to its first call (the wasm compiled, a thread and a VM started)",
				firsts.map(({ call }) => call),
			);
			results.time(
				"a worker's first script, send to settled",
				firsts.map(({ settled }) => settled),
			);
			results.memory("worker, after 1 script", await fleet.settled(), BUDGET);
			const later: number[] = [];
			let run = 1;
			for (const after of AFTER) {
				for (; run < after; run++) {
					const took = await script();
					if (later.length < LATER) later.push(took);
				}
				results.memory(`worker, after ${after} scripts`, await fleet.settled(), BUDGET);
			}
			results.time("a later script, send to settled, every worker at once", later);
			// The first makes the other conversation: not timed.
			await benchCommand(fleet.dataDir, "cmbench.ping");
			const idlePing = await benchCommand(fleet.dataDir, "cmbench.ping");
			const phases = Date.now();
			for (const [name, command] of [
				["one script computing", "cmbench.spin-1"],
				["three scripts computing at once", "cmbench.spin-3"],
				["one script waiting on a parked call", "cmbench.wait-1"],
				["three scripts waiting on a parked call", "cmbench.wait-3"],
			] as const) {
				await benchCommand(fleet.dataDir, command);
				// While they run or wait: a figure, not the settled budget.
				results.memory(`worker, ${name}`, await fleet.settled());
				if (command === "cmbench.spin-3") {
					const busyPing = await benchCommand(fleet.dataDir, "cmbench.ping");
					results.time("another conversation's answer while three scripts compute", busyPing as number[]);
					results.time("another conversation's answer while none does", idlePing as number[]);
				}
				await benchCommand(fleet.dataDir, "cmbench.stop");
			}
			results.memory("worker, peak while scripts computed or waited", fleet.peaks(phases));
			results.memory("worker, after the computing and waiting scripts ended", await fleet.settled(), BUDGET);
		});
	} finally {
		await rm(root, { recursive: true, force: true });
	}
}

/**
 * A script that made `calls` calls and was cut off in its next one by a close, reopened `REPLAYS` times: from the
 * reopen until it makes its next call live (the journal replayed), ms.
 */
async function replays(calls: number): Promise<number[]> {
	const times: number[] = [];
	for (let i = 0; i < REPLAYS; i++) {
		const root = await mkdtemp(join(tmpdir(), "pi-roam-bench-replay-"));
		try {
			times.push(await replay(join(root, "durable.sqlite"), calls));
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	}
	return times;
}

/** One replay of a script with `calls` journaled calls, on `file`: from the reopen until its next live call. */
async function replay(file: string, calls: number): Promise<number> {
	const faux = fauxProvider({ provider: "faux", models: [{ id: "m1" }] });
	const blocked = Promise.withResolvers<void>();
	const live = Promise.withResolvers<void>();
	const tools = defineExtension({
		name: "bench.tools",
		tools: [
			defineTool({
				name: "quick",
				description: "Answers at once.",
				parameters: obj({}),
				structuredOutputSchema: str(),
				replay: "safe",
				execute: async () => ({ output: [{ type: "text", text: "ok" }], structuredOutput: "ok" }),
			}),
			// Not safe to replay: cut off by the close, it answers `interrupted` after the reopen, and the script goes on.
			defineTool({
				name: "block",
				description: "Waits until the harness closes.",
				parameters: obj({}),
				structuredOutputSchema: str(),
				execute: async (_args, _api, ctx: Context) => {
					blocked.resolve();
					await untilAborted(ctx);
					throw new Error("closed");
				},
			}),
			defineTool({
				name: "mark",
				description: "Marks that the script runs live.",
				parameters: obj({}),
				structuredOutputSchema: str(),
				execute: async () => {
					live.resolve();
					return { output: [{ type: "text", text: "ok" }], structuredOutput: "ok" };
				},
			}),
		],
	});
	const code = [
		`for (let i = 0; i < ${calls}; i++) await tools.quick({});`,
		"try { await tools.block({}); } catch {}",
		"return await tools.mark({});",
	].join("\n");
	faux.setResponses([fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" })]);
	const open = async () => {
		const registry = createRegistry();
		registry.install(
			sessionCodemode(
				() => workerSandbox({ worker: undefined }),
				() => undefined,
			),
		);
		registry.install(tools);
		const models = createModels();
		models.setProvider(faux.provider);
		const harness = await Harness.open(await openNodeSqliteStorage(file), { models, registry }, context);
		harness.resume();
		return harness;
	};
	const first = await open();
	const root = await first.root(context, { agent: { model: { provider: "faux", modelId: "m1" } } });
	await root.submit({ type: "input", content: "go" }, context);
	await blocked.promise;
	await first.close(context);
	faux.setResponses([fauxAssistantMessage([fauxText("done")])]);
	const reopening = performance.now();
	const second = await open();
	await live.promise;
	const took = performance.now() - reopening;
	await second.close(context);
	return took;
}

await workers();
for (const calls of [10, 100] as const) {
	const times = await replays(calls);
	results.time(`replay: a script with ${calls} journaled calls, reopen to live`, times.slice(1), { cold: times[0]! });
}
await results.write();
// A release run fails when a worker passed its budget, its JSON written for a look; a source run declares none.
failOverBudget(results);
