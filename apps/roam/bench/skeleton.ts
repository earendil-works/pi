// The skeleton's numbers (ERNDL-954), with Pi Roam launched as its owner starts it, each phase timed at the boundary
// its label names, in the order a Pi meets them:
// - the server's launch to ready: `pi-roam server` spawned until it printed its port; the first launch cold
//   (the release: an empty Node compile cache), then warm;
// - an apply with nothing changed right after each launch, before any worker, where it builds the worker plugins (the
//   rollout's set of every kind); the first launch's apart;
// - a session worker's start: the probe's command `probe.start` (the probe copied into the Pi's user root: it makes a
//   real session in Pi) until the server holds the worker's object (admission, fork, load, handshake) and answered; the
//   first after the start, before any apply, also builds the worker plugins (their first need), and is the cold run;
// - an apply with nothing changed with the workers running (the owner's `apply` over the data directory's socket until
//   its answer; one that is not a rollout to every host ends the bench): the first also records the bases (the page's
//   build and the base scans) and is the cold run, the next build nothing;
// - memory: USS of the server and of each idle worker (the budget's 55 MiB), each read settled (`performance.md`; the
//   server after a full garbage collection, through the bench's `gc` plugin), and the server's V8 heap and external
//   memory right after that collection.
// Times are medians of 20 runs (10 quick) with min and max, the first (cold) run apart. Every number is a metric of the
// result format (`support/result.ts`), so `bench:compare` compares it.
// Run from apps/roam, with Node 26: node --conditions=source --disable-warning=ExperimentalWarning bench/skeleton.ts
// [--release <dir>]: with it, the release `npm run release:roam:local -- --out <dir>` installed in `<dir>/install` runs.
// Every launched server is stopped however the bench ends (`support/launched.ts`).

import { cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import type { ApplyAnswer } from "@earendil-works/pi-roam/v1/server";
import { COMMAND } from "../src/install.ts";
import { askServer, type Reply, type ServerAnswer } from "../src/local-socket.ts";
import { childrenOf, PROBE } from "../test/support.ts";
import { launchTracked, withServer } from "./support/launched.ts";
import {
	GC_PLUGIN,
	SERVER_HEAP_THRESHOLD,
	SERVER_USS_THRESHOLD,
	settledAll,
	settledServer,
	WORKER_BUDGET_MIB,
} from "./support/memory.ts";
import { benchResults } from "./support/result.ts";

/**
 * Node's arguments that run the `pi-roam` command: the release installed in `--release`, else this checkout's source.
 */
const { release } = parseArgs({ options: { release: { type: "string" } } }).values;
const ROAM =
	release === undefined
		? COMMAND
		: [join(release, "install", "node_modules", "@earendil-works", "pi-roam", "dist", "pi-roam.js")];
console.log(
	`Pi Roam from ${release === undefined ? "source" : `the release in ${release}`}, Node ${process.versions.node}`,
);

const results = benchResults("skeleton");

/** How many warm launches, worker starts and applies are measured (the cold first comes on top). */
const RUNS = results.runs(20, 10);

const root = await mkdtemp(join(tmpdir(), "pi-roam-bench-"));
// The release enables Node's compile cache: a directory of the bench's own, empty for the cold launch. A source run
// has none (as a checkout's `pi-roam`), whatever this shell set.
const env =
	release === undefined
		? { ...process.env, NODE_COMPILE_CACHE: undefined }
		: { ...process.env, NODE_COMPILE_CACHE: join(root, "compile-cache") };
try {
	const launches: number[] = [];
	const firstApplies: number[] = [];
	for (let i = 0; i <= RUNS; i++) {
		const started = performance.now();
		const server = await launchTracked(ROAM, join(root, `launch-${i % 2}`), env);
		launches.push(performance.now() - started);
		await withServer(server, async () => firstApplies.push(await apply(server.dataDir)));
	}
	results.time("server: launch to ready", launches.slice(1), { cold: launches[0]! });
	results.time("apply after the start, no worker (builds)", firstApplies.slice(1), { cold: firstApplies[0]! });

	const dataDir = join(root, "pi");
	await mkdir(dataDir, { mode: 0o700 });
	await cp(PROBE, join(dataDir, "plugins", "probe"), { recursive: true });
	await cp(GC_PLUGIN, join(dataDir, "plugins", "gc"), { recursive: true });
	const server = await launchTracked(ROAM, dataDir, env);
	try {
		const starts: number[] = [];
		for (let i = 0; i <= RUNS; i++) {
			const started = performance.now();
			const answer = await askServer(dataDir, { kind: "command", name: "probe.start" }, 60_000);
			if (answer.kind !== "answered" || answer.answer.kind !== "answer")
				throw new Error(`bench: ${JSON.stringify(answer)}`);
			starts.push(performance.now() - started);
		}
		results.time("worker: start to its first object", starts.slice(1), { cold: starts[0]! });
		const applies: number[] = [];
		for (let i = 0; i <= RUNS; i++) applies.push(await apply(server.dataDir));
		results.time("apply, nothing changed, the workers running", applies.slice(1), { cold: applies[0]! });
		const workers = (await childrenOf(server.pid)).filter(({ args }) =>
			args.some((arg) => /[/\\]worker\.(js|ts)$/.test(arg)),
		);
		if (workers.length !== starts.length) {
			throw new Error(`bench: ${workers.length} workers run, not ${starts.length}`);
		}
		const [serverMemory, idle] = await Promise.all([
			settledServer(server.dataDir, server.pid),
			settledAll(workers.map(({ pid }) => pid)),
		]);
		results.memory("server, settled", [serverMemory.uss], { threshold: SERVER_USS_THRESHOLD });
		results.memory("server heap after a full GC", [serverMemory.heap], { threshold: SERVER_HEAP_THRESHOLD });
		results.memory("idle worker, settled (each worker)", idle, { budget: WORKER_BUDGET_MIB });
	} finally {
		await server.stop();
	}
} finally {
	await rm(root, { recursive: true, force: true });
}
await results.write();

/**
 * The time of an apply over `dataDir`'s socket, as `pi-roam apply` asks it; throws unless it rolled out to every host.
 */
async function apply(dataDir: string): Promise<number> {
	const started = performance.now();
	const applied = await askServer(dataDir, { kind: "command", name: "apply" }, 60_000);
	const ms = performance.now() - started;
	rolledOut(applied);
	return ms;
}

/** Throws unless `reply` is an apply's answer that rolled out to every host with no plugin failed. */
function rolledOut(reply: Reply<ServerAnswer>): void {
	if (reply.kind === "answered" && reply.answer.kind === "answer") {
		// The control plugin's answer to `apply`.
		const { steps, stopped } = reply.answer.value as ApplyAnswer;
		const hosts = steps.flatMap((step) => step.hosts);
		if (stopped === null && hosts.every((host) => host.kind === "reloaded" && host.failed.length === 0)) return;
	}
	throw new Error(`bench: the apply failed: ${JSON.stringify(reply)}`);
}
