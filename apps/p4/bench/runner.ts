// The runner's numbers with 20 session workers (ERNDL-1295), p4 or p3 (`--app p3`, the A/B's other side) launched as
// its owner starts it from this checkout's source, both with the same user-root plugin (`plugins/worker-start/`, its
// imports of the app's API rewritten for p3) whose worker object shows the version of its script, in the order a Pi
// meets them:
// - 20 workers started one after another, each until its object is live, the first (it builds the worker plugins)
//   apart: on p4 by the plugin's command `bench.start` (the server holds the object; a launched p4 has no sign-in for a
//   client), on p3 by the owner's client holding it on a session made first through p3's sessions plugin (p3's route
//   admits nobody, the server neither, to a worker without a session);
// - an apply after the worker plugin's script changed (`version.ts` rewritten, then 1 s for the server's watcher to mark
//   it): it ships to all 20; checked: the workers step lists each of the 20 sessions reloaded with no plugin failed, and
//   every held object then shows the new version; 10 rounds;
// - an apply with nothing changed right after each, the 20 workers running (checked: no step stopped, nothing failed);
// - memory after the 10 rollouts: the server's USS and the workers' (median), each read settled (`performance.md`).
// Not like for like beyond the rollouts: p3's server and workers load every built-in plugin of p3, p4's only its own.
// Run from apps/p4 with Node 26: node --conditions=source --disable-warning=ExperimentalWarning bench/runner.ts
// [--app p3]. Every launched server is stopped however the bench ends (`launched.ts`).

import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { ownerClient } from "@earendil-works/p3/v1/testing";
import type { Reference } from "@earendil-works/p4/v1";
import type { ApplyAnswer } from "@earendil-works/p4/v1/server";
import { COMMAND as P3_COMMAND } from "../../p3/src/install.ts";
import { newSession, TMP } from "../../p3/test/support.ts";
import { COMMAND } from "../src/install.ts";
import { askServer, type Reply, type ServerAnswer } from "../src/local-socket.ts";
import { childrenOf } from "../test/support.ts";
import { launchTracked } from "./launched.ts";
import { line, median, mib, settled, stats } from "./measure.ts";
import { BenchWorker } from "./plugins/worker-start/contract.ts";

/** Which app runs: p4 (A), or p3 on main (B). */
const app = parseArgs({ options: { app: { type: "string", default: "p4" } } }).values.app;
if (app !== "p4" && app !== "p3") throw new Error(`bench: --app p4 or p3, not ${app}`);
console.log(`${app} from source, Node ${process.versions.node}`);

/** How many workers run. */
const WORKERS = 20;

/** How many rollouts of a changed worker script are measured. */
const ROUNDS = 10;

/** The bench's plugin, as written for p4. */
const PLUGIN = fileURLToPath(new URL("./plugins/worker-start/", import.meta.url));

const root = await mkdtemp(join(tmpdir(), `${app}-runner-bench-`));
try {
	const dataDir = join(root, "pi");
	const plugin = join(dataDir, "plugins", "worker-start");
	await mkdir(dataDir, { mode: 0o700 });
	await installPlugin(plugin);
	// A checkout's `p4` has no compile cache, whatever this shell set.
	const server = await launchTracked(app === "p4" ? COMMAND : P3_COMMAND, dataDir, {
		...process.env,
		NODE_COMPILE_CACHE: undefined,
	});
	const driver = app === "p4" ? p4Driver(dataDir) : await p3Driver(dataDir, server.port);
	try {
		const starts: number[] = [];
		for (let i = 0; i < WORKERS; i++) starts.push(await driver.start(i));
		line("worker: start to its object, the first (builds)", `${starts[0]!.toFixed(0)} ms`);
		line(`worker: start to its object, the next ${WORKERS - 1}`, stats(starts.slice(1)));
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
		line(`apply, a worker plugin changed, ${WORKERS} workers`, stats(changed, 1));
		line(`apply, nothing changed, ${WORKERS} workers`, stats(unchanged, 1));
		line(`server, settled after ${ROUNDS} rollouts`, `USS ${mib(await settled(server.pid))}`);
		const workers = (await childrenOf(server.pid)).filter(({ args }) =>
			args.some((arg) => /[/\\]worker\.(js|ts)$/.test(arg)),
		);
		if (workers.length !== WORKERS) throw new Error(`bench: ${workers.length} workers run, not ${WORKERS}`);
		const uss = await Promise.all(workers.map(({ pid }) => settled(pid)));
		line(`worker, settled after ${ROUNDS} rollouts (median of ${uss.length})`, `USS ${mib(median(uss))}`);
	} finally {
		await driver.close();
		await server.stop();
	}
} finally {
	await rm(root, { recursive: true, force: true });
}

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

/** p3's: the owner's client, each worker's object held on a session made through p3's sessions plugin. */
async function p3Driver(dataDir: string, port: number): Promise<Driver> {
	const client = await ownerClient(dataDir, port, context, 30_000);
	const held: Reference<typeof BenchWorker>[] = [];
	return {
		start: async (i) => {
			const session = await newSession(client, `bench ${i}`, context, TMP);
			const started = performance.now();
			held.push(await client.get(BenchWorker, { session }, context));
			return performance.now() - started;
		},
		versions: async () => held.map((worker) => (worker.state.value.kind === "live" ? worker.version.value : null)),
		close: () => client.close(context),
	};
}

/** Copies the bench's plugin to `dir`, importing p3's API instead of p4's when p3 runs. */
async function installPlugin(dir: string): Promise<void> {
	await cp(PLUGIN, dir, { recursive: true });
	if (app === "p4") return;
	for (const file of await readdir(dir)) {
		if (!file.endsWith(".ts")) continue;
		const text = await readFile(join(dir, file), "utf8");
		await writeFile(join(dir, file), text.replaceAll("@earendil-works/p4/", "@earendil-works/p3/"));
	}
}

/** A command's answer; throws unless it answered. */
function answerOf(reply: Reply<ServerAnswer>): unknown {
	if (reply.kind === "answered" && reply.answer.kind === "answer") return reply.answer.value;
	throw new Error(`bench: ${JSON.stringify(reply)}`);
}

/**
 * The time of an apply over `dataDir`'s socket, as `p4 apply` asks it; throws unless no step stopped, no host failed and
 * the workers step reloaded exactly `reloaded` sessions.
 */
async function applied(dataDir: string, reloaded: number): Promise<number> {
	const started = performance.now();
	const reply = await askServer(dataDir, { kind: "command", name: "apply" }, 120_000);
	const ms = performance.now() - started;
	// The control plugin's answer to `apply`; p3's hosts on main are untagged (`failed?`, `stopped?`, `error?`).
	const answer = answerOf(reply) as {
		readonly steps: readonly { readonly name: string; readonly hosts: readonly (ApplyHost | P3Host)[] }[];
		readonly stopped: string | null;
	};
	const hosts = answer.steps.flatMap(({ hosts }) => hosts);
	const workers = answer.steps.find(({ name }) => name === "workers")?.hosts ?? [];
	if (answer.stopped !== null || !hosts.every(fine) || workers.length !== reloaded) {
		throw new Error(`bench: the apply did not reload ${reloaded} workers cleanly: ${JSON.stringify(answer)}`);
	}
	return ms;
}

/** One host of p4's `ApplyAnswer`. */
type ApplyHost = ApplyAnswer["steps"][number]["hosts"][number];

/** One host of p3's answer on main. */
type P3Host = {
	readonly host: string;
	readonly failed?: readonly string[];
	readonly stopped?: true;
	readonly error?: string;
};

/** Whether a host reloaded with no plugin failed. */
function fine(host: ApplyHost | P3Host): boolean {
	// A trust boundary of a kind: the answer is JSON from the app the bench launched, of one of two shapes.
	if ("kind" in host) return host.kind === "reloaded" && host.failed.length === 0;
	return (host.failed?.length ?? 0) === 0 && host.stopped === undefined && host.error === undefined;
}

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
