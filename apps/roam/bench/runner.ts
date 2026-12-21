// The runner's numbers with 20 session workers (ERNDL-1295), Pi Roam launched as its owner starts it from this
// checkout's source, with a user-root plugin (`plugins/worker-start/`) whose worker object shows the version of its
// script, in the order a Pi meets them:
// - 20 workers started one after another, each until its object is live, the first (it builds the worker plugins)
//   apart, by the plugin's command `bench.start` (the server holds the object; a launched Pi Roam server has no sign-in
//   for a client);
// - an apply after the worker plugin's script changed (`version.ts` rewritten, then 1 s for the server's watcher to
//   mark it): it ships to all 20; checked: the workers step lists each of the 20 sessions reloaded with no plugin
//   failed, and every held object then shows the new version; 20 rounds (10 quick), the first apart as the cold run (it
//   also records the bases, `performance.md`);
// - an apply with nothing changed right after each, the 20 workers running (checked: no step stopped, nothing failed);
// - memory before the rollouts and after them: the server's USS and each worker's, read settled (`performance.md`; the
//   server after a full garbage collection, through the bench's `gc` plugin, with its V8 heap and external memory right
//   after it), each worker's with the budget's 55 MiB, so a rollout's growth shows.
// Every number is a metric of the result format (`support/result.ts`); quick runs (`PI_ROAM_BENCH_QUICK=1`) measure 10
// rollouts, with the same 20 workers (with 4, a run's median moved by 20 %: a same-commit quick compare called the
// applies regressed, 2026-11-30).
// Run from apps/roam with Node 26: node --conditions=source --disable-warning=ExperimentalWarning bench/runner.ts. Every
// launched server is stopped however the bench ends (`support/launched.ts`).

import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import type { ApplyAnswer } from "@earendil-works/pi-roam/v1/server";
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
import { benchResults } from "./support/result.ts";

console.log(`Pi Roam from source, Node ${process.versions.node}`);

const results = benchResults("runner");

/** How many workers run. */
const WORKERS = 20;

/** How many rollouts of a changed worker script are measured. */
const ROUNDS = results.runs(20, 10);

/** The bench's plugin. */
const PLUGIN = fileURLToPath(new URL("./plugins/worker-start/", import.meta.url));

const root = await mkdtemp(join(tmpdir(), "pi-roam-runner-bench-"));
try {
	const dataDir = join(root, "pi");
	const plugin = join(dataDir, "plugins", "worker-start");
	await mkdir(dataDir, { mode: 0o700 });
	await cp(PLUGIN, plugin, { recursive: true });
	await cp(GC_PLUGIN, join(dataDir, "plugins", "gc"), { recursive: true });
	// A checkout's `pi-roam` has no compile cache, whatever this shell set.
	const server = await launchTracked(COMMAND, dataDir, { ...process.env, NODE_COMPILE_CACHE: undefined });
	try {
		const starts: number[] = [];
		for (let i = 0; i < WORKERS; i++) starts.push(await startWorker(dataDir));
		results.time("worker: start to its object", starts.slice(1), { cold: starts[0]! });
		await memory(dataDir, server.pid, "before the rollouts");
		const changed: number[] = [];
		const unchanged: number[] = [];
		for (let round = 1; round <= ROUNDS; round++) {
			const version = String(round);
			await writeFile(join(plugin, "version.ts"), `export const VERSION = ${JSON.stringify(version)};\n`);
			await sleep(1000);
			changed.push(await applied(dataDir, WORKERS));
			await shown(dataDir, version);
			unchanged.push(await applied(dataDir, 0));
		}
		results.time(`apply, a worker plugin changed, ${WORKERS} workers`, changed.slice(1), { cold: changed[0]! });
		results.time(`apply, nothing changed, ${WORKERS} workers`, unchanged);
		await memory(dataDir, server.pid, "after the rollouts");
	} finally {
		await server.stop();
	}
} finally {
	await rm(root, { recursive: true, force: true });
}
await results.write();

/** Starts a worker by the plugin's command `bench.start`: its time until its object is live. */
async function startWorker(dataDir: string): Promise<number> {
	const started = performance.now();
	answerOf(await askServer(dataDir, { kind: "command", name: "bench.start" }, 60_000));
	return performance.now() - started;
}

/** The version each started worker's object shows now (`null`: not live), by the plugin's command `bench.versions`. */
async function versionsShown(dataDir: string): Promise<readonly (string | null)[]> {
	const reply = await askServer(dataDir, { kind: "command", name: "bench.versions" }, 10_000);
	return answerOf(reply) as readonly (string | null)[];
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
 * The time of an apply over `dataDir`'s socket, as `pi-roam apply` asks it; throws unless no step stopped, no host
 * failed and the workers step reloaded exactly `reloaded` sessions.
 */
async function applied(dataDir: string, reloaded: number): Promise<number> {
	const started = performance.now();
	const reply = await askServer(dataDir, { kind: "command", name: "apply" }, 120_000);
	const ms = performance.now() - started;
	// The control plugin's answer to `apply`, JSON of the server the bench launched.
	const answer = answerOf(reply) as ApplyAnswer;
	const fine = answer.steps.every(({ hosts }) =>
		hosts.every((host) => host.kind === "reloaded" && host.failed.length === 0),
	);
	const workers = answer.steps.find(({ name }) => name === "workers")?.hosts ?? [];
	if (answer.stopped !== null || !fine || workers.length !== reloaded) {
		throw new Error(`bench: the apply did not reload ${reloaded} workers cleanly: ${JSON.stringify(answer)}`);
	}
	return ms;
}

/** Waits until every started worker shows `version` (10 s at most); throws naming what they show. */
async function shown(dataDir: string, version: string): Promise<void> {
	const deadline = performance.now() + 10_000;
	let versions: readonly (string | null)[] = [];
	while (performance.now() < deadline) {
		versions = await versionsShown(dataDir);
		if (versions.length === WORKERS && versions.every((shown) => shown === version)) return;
		await sleep(20);
	}
	throw new Error(`bench: the workers show ${JSON.stringify(versions)}, not ${version}`);
}
