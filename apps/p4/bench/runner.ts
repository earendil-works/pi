// The runner's numbers with 20 session workers (ERNDL-1295), p4 or p3 (`--app p3`, the A/B's other side) launched as
// its owner starts it from this checkout's source, both with the same user-root plugin (`plugins/worker-start/`, its
// imports of the app's API rewritten for p3) whose worker object shows the version of its script, in the order a Pi
// meets them:
// - 20 workers started one after another, each until its object is live, the first (it builds the worker plugins)
//   apart: on p4 by the plugin's command `bench.start` (the server holds the object; a launched p4 has no sign-in for a
//   client), on p3 by the owner's client holding it on a session made first through p3's sessions plugin (p3's route
//   admits nobody, the server neither, to a worker without a session);
// - an apply after the worker plugin's script changed (`version.ts` rewritten, then 1 s for the server's watcher to
//   mark it): it ships to all 20; checked: the workers step lists each of the 20 sessions reloaded with no plugin
//   failed, and every held object then shows the new version; 20 rounds (10 quick), the first apart as the cold run (on
//   p4 it also records the bases, `testing.md`, "Performance");
// - an apply with nothing changed right after each, the 20 workers running (checked: no step stopped, nothing failed);
// - memory before the rollouts and after them: the server's USS and each worker's, read settled (`testing.md`, "Performance"; the
//   server after a full garbage collection, through the bench's `gc` plugin, with its V8 heap and external memory right
//   after it), each worker's with the budget's 55 MiB, so a rollout's growth shows.
// Every number is a metric of the result format (`support/result.ts`); quick runs (`P4_BENCH_QUICK=1`) measure 10
// rollouts, with the same 20 workers (with 4, a run's median moved by 20 %: a same-commit quick compare called the
// applies regressed, 2026-11-30). The metrics are named alike for p4 and p3, so `bench:compare --against p3` pairs
// them.
// Not like for like beyond the change: p3's server and workers load every built-in plugin of p3, p4's only its own, and
// a reload ships a worker's whole script set (p3's is about 405 KB, ERNDL-1310), so the rollout row is mostly the set's
// size; the p3 side lives in `support/p3-side.ts`.
// Run from apps/p4 with Node 26: node --conditions=source --disable-warning=ExperimentalWarning bench/runner.ts
// [--app p3]. Every launched server is stopped however the bench ends (`support/launched.ts`).

import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import type { ApplyAnswer } from "@earendil-works/p4/v1/server";
import { COMMAND } from "../src/install.ts";
import { askServer, type Reply, type ServerAnswer } from "../src/local-socket.ts";
import { childrenOf } from "../test/support.ts";
import { launchTracked } from "./support/launched.ts";
import {
	GC_PLUGIN,
	SERVER_HEAP_THRESHOLD,
	SERVER_USS_THRESHOLD,
	settledAll,
	settledServer,
	WORKER_BUDGET_MIB,
} from "./support/memory.ts";
import { forP3, P3_COMMAND, type P3Host, p3Driver, p3Reloaded } from "./support/p3-side.ts";
import { benchResults } from "./support/result.ts";

/** Which app runs: p4 (A), or p3 on main (B). */
const app = parseArgs({ options: { app: { type: "string", default: "p4" } } }).values.app;
if (app !== "p4" && app !== "p3") throw new Error(`bench: --app p4 or p3, not ${app}`);
console.log(`${app} from source, Node ${process.versions.node}`);

const results = benchResults("runner");

/** How many workers run. */
const WORKERS = 20;

/** How many rollouts of a changed worker script are measured. */
const ROUNDS = results.runs(20, 10);

/** The bench's plugin, as written for p4. */
const PLUGIN = fileURLToPath(new URL("./plugins/worker-start/", import.meta.url));

const root = await mkdtemp(join(tmpdir(), `${app}-runner-bench-`));
try {
	const dataDir = join(root, "pi");
	const plugin = join(dataDir, "plugins", "worker-start");
	await mkdir(dataDir, { mode: 0o700 });
	await installPlugin(PLUGIN, plugin);
	await installPlugin(GC_PLUGIN, join(dataDir, "plugins", "gc"));
	// A checkout's `p4` has no compile cache, whatever this shell set.
	const server = await launchTracked(app === "p4" ? COMMAND : P3_COMMAND, dataDir, {
		...process.env,
		NODE_COMPILE_CACHE: undefined,
	});
	const driver = app === "p4" ? p4Driver(dataDir) : await p3Driver(dataDir, server.port);
	try {
		const starts: number[] = [];
		for (let i = 0; i < WORKERS; i++) starts.push(await driver.start(i));
		results.time("worker: start to its object", starts.slice(1), { cold: starts[0]! });
		await memory(dataDir, server.pid, "before the rollouts");
		const changed: number[] = [];
		const unchanged: number[] = [];
		for (let round = 1; round <= ROUNDS; round++) {
			const version = String(round);
			await writeFile(join(plugin, "version.ts"), `export const VERSION = ${JSON.stringify(version)};\n`);
			await sleep(1000);
			changed.push(await applied(dataDir, WORKERS));
			await shown(driver, version);
			unchanged.push(await applied(dataDir, 0));
		}
		results.time(`apply, a worker plugin changed, ${WORKERS} workers`, changed.slice(1), { cold: changed[0]! });
		results.time(`apply, nothing changed, ${WORKERS} workers`, unchanged);
		await memory(dataDir, server.pid, "after the rollouts");
	} finally {
		await driver.close();
		await server.stop();
	}
} finally {
	await rm(root, { recursive: true, force: true });
}
await results.write();

/** How the bench starts workers and reads what they show, per app. */
type Driver = {
	/** Starts the `i`th worker: its time until its object is live. */
	start(i: number): Promise<number>;
	/** The version each started worker's object shows now (`null`: not live). */
	versions(): Promise<readonly (string | null)[]>;
	close(): Promise<void>;
};

/** p4's: the plugin's commands over the data directory's socket. */
function p4Driver(dataDir: string): Driver {
	return {
		start: async () => {
			const started = performance.now();
			answerOf(await askServer(dataDir, { kind: "command", name: "bench.start" }, 60_000));
			return performance.now() - started;
		},
		versions: async () =>
			answerOf(await askServer(dataDir, { kind: "command", name: "bench.versions" }, 10_000)) as readonly (
				| string
				| null
			)[],
		close: async () => {},
	};
}

/** Copies the bench plugin `source` to `dir`, importing p3's API instead of p4's when p3 runs. */
async function installPlugin(source: string, dir: string): Promise<void> {
	await cp(source, dir, { recursive: true });
	if (app === "p3") await forP3(dir);
}

/** Records the settled USS of the server `pid` on the data directory `dataDir` and of each of its workers, as `when`. */
async function memory(dataDir: string, pid: number, when: string): Promise<void> {
	const workers = (await childrenOf(pid)).filter(({ args }) => args.some((arg) => /[/\\]worker\.(js|ts)$/.test(arg)));
	if (workers.length !== WORKERS) throw new Error(`bench: ${workers.length} workers run, not ${WORKERS}`);
	const [server, uss] = await Promise.all([
		settledServer(dataDir, pid),
		settledAll(workers.map((worker) => worker.pid)),
	]);
	results.memory(`server, settled ${when}`, [server.uss], { threshold: SERVER_USS_THRESHOLD });
	results.memory(`server heap after a full GC ${when}`, [server.heap], { threshold: SERVER_HEAP_THRESHOLD });
	results.memory(`worker, settled ${when} (each worker)`, uss, { budget: WORKER_BUDGET_MIB });
}

/** A command's answer; throws unless it answered. */
function answerOf(reply: Reply<ServerAnswer>): unknown {
	if (reply.kind === "answered" && reply.answer.kind === "answer") return reply.answer.value;
	throw new Error(`bench: ${JSON.stringify(reply)}`);
}

/**
 * The time of an apply over `dataDir`'s socket, as `p4 apply` asks it; throws unless no step stopped, no host failed
 * and the workers step reloaded exactly `reloaded` sessions.
 */
async function applied(dataDir: string, reloaded: number): Promise<number> {
	const started = performance.now();
	const reply = await askServer(dataDir, { kind: "command", name: "apply" }, 120_000);
	const ms = performance.now() - started;
	// The control plugin's answer to `apply`, JSON of the app the bench launched: its hosts are p4's tagged ones or
	// p3's untagged ones (`p3-side.ts`), as that app answers them.
	const answer = answerOf(reply) as {
		readonly steps: readonly { readonly name: string; readonly hosts: readonly unknown[] }[];
		readonly stopped: string | null;
	};
	const hosts = answer.steps.flatMap(({ hosts }) => hosts);
	const fine =
		app === "p3"
			? (hosts as readonly P3Host[]).every(p3Reloaded)
			: (hosts as readonly ApplyHost[]).every((host) => host.kind === "reloaded" && host.failed.length === 0);
	const workers = answer.steps.find(({ name }) => name === "workers")?.hosts ?? [];
	if (answer.stopped !== null || !fine || workers.length !== reloaded) {
		throw new Error(`bench: the apply did not reload ${reloaded} workers cleanly: ${JSON.stringify(answer)}`);
	}
	return ms;
}

/** One host of p4's `ApplyAnswer`. */
type ApplyHost = ApplyAnswer["steps"][number]["hosts"][number];

/** Waits until every worker `driver` started shows `version` (10 s at most); throws naming what they show. */
async function shown(driver: Driver, version: string): Promise<void> {
	const deadline = performance.now() + 10_000;
	let versions: readonly (string | null)[] = [];
	while (performance.now() < deadline) {
		versions = await driver.versions();
		if (versions.length === WORKERS && versions.every((shown) => shown === version)) return;
		await sleep(20);
	}
	throw new Error(`bench: the workers show ${JSON.stringify(versions)}, not ${version}`);
}
