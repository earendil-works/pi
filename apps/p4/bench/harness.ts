// The harness core's numbers (ERNDL-1265), in two parts.
// - Applying a holding, in this process, p4's agent parts (`plugins/harness/agent-parts.ts`) against p3's (main's,
//   `harness-p3-side.ts`), with 10 kinds each holding one thing whose part gives one tool per granted tick: a grant
//   change of one kind (3 ticks, then 2, alternating) timed from the holding's value to its extension installed, the
//   registry's publications per apply, the heap after GC over 1,000 such applies, and the heap one installed part keeps
//   (100 kinds against none).
// - Session workers of a launched `p4 server` (this checkout's source, or the release with `--release <dir>`), each
//   running the harness with a login whose provider is pi-ai's real Anthropic provider against a local HTTPS stub
//   (`stub.ts`) and two tools (`plugins/hbench/`): a worker's start until its harness resumed (the first cold), the
//   first streamed answer, and every worker's USS idle, after the answer, at its peak (sampled each 250 ms through a burst of 20 turns, two in
//   three with a tool call, until settled after it) and after it: the memory test of performance.md (p3's old base,
//   `753bc0bb2:apps/p3/old/test/release/memory.test.ts`), ported; the coding tools and a subagent tool join it with
//   ERNDL-1268 and ERNDL-1266.
// Run from apps/p4, with Node 26, through heavy.sh bench:
//   node --expose-gc --conditions=source --disable-warning=ExperimentalWarning bench/harness.ts [--release <dir>]

import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { BACKGROUND_CONTEXT as context, type TableItem } from "@earendil-works/p4/v1";
import {
	createRegistry,
	defineTool,
	type HarnessEffects,
	type HarnessSession,
	type HeldThing,
	type ThingHarness,
} from "@earendil-works/p4/v1/worker";
import { obj } from "@earendil-works/pi-schema";
import { build } from "esbuild";
import { AgentParts } from "../plugins/harness/agent-parts.ts";
import { COMMAND } from "../src/install.ts";
import { askServer } from "../src/local-socket.ts";
import { childrenOf } from "../test/support.ts";
import { p3Side } from "./harness-p3-side.ts";
import { launchTracked } from "./launched.ts";
import { line, median, mib, settled, stats, uss } from "./measure.ts";
import { startStub } from "./stub.ts";

/** One side of the apply rows: a holding applied with kind 0's grant `grant` (0: 3 ticks, 1: 2), the others unchanged. */
export type ApplySide = { apply(grant: number): void; publications(): number };

const { release } = parseArgs({ options: { release: { type: "string" } } }).values;
console.log(`p4 from ${release === undefined ? "source" : `the release in ${release}`}, Node ${process.versions.node}`);

/** How many applies the apply rows time, and how many workers the worker rows start. */
const APPLIES = 1000;
const WORKERS = 10;

const gc = (globalThis as { gc?: () => void }).gc;
if (gc === undefined) throw new Error("bench/harness.ts: run with --expose-gc");

for (const [name, side] of [
	["p4", p4Side],
	["p3", p3Side],
] as const) {
	const times: number[] = [];
	const heap: number[] = [];
	const kinds = side(10);
	kinds.apply(1);
	const before = kinds.publications();
	for (let i = 0; i < APPLIES; i++) {
		const started = performance.now();
		kinds.apply(i % 2);
		times.push(performance.now() - started);
		if (i === 0 || i === APPLIES / 2 - 1 || i === APPLIES - 1) heap.push(settledHeap());
	}
	line(
		`${name}: a grant change of 1 of 10 kinds, applied`,
		`${stats(times.slice(1), 3)}, first ${times[0]!.toFixed(3)} ms`,
	);
	line(`${name}: publications per apply`, ((kinds.publications() - before) / APPLIES).toFixed(2));
	line(`${name}: heap after GC, applies 1/${APPLIES / 2}/${APPLIES}`, heap.map((kib) => `${kib} KiB`).join(", "));
	line(`${name}: heap one installed part keeps`, `${partHeap(side).toFixed(2)} KiB`);
}

await workers();

/** p4's agent parts over `kinds` kinds (`ApplySide`). */
function p4Side(kinds: number): ApplySide {
	const registry = createRegistry();
	let publications = 0;
	registry.subscribe(() => publications++);
	const session = { session: "s1", workspace: "s1" } as unknown as HarnessSession;
	// The parts here give no effect: nothing reads the effects' harness.
	const parts = new AgentParts(
		registry,
		session,
		{ before: [], after: [] },
		new Map(),
		{} as HarnessEffects,
		() => {},
		context,
	);
	const table = new Map(
		Array.from({ length: kinds }, (_, i): [string, TableItem<ThingHarness>] => {
			const kind = `bench.k${i}`;
			const part = (things: readonly HeldThing[]) => ({ tools: toolsOf(kind, things) });
			return [kind, { value: { kind, part }, plugin: "bench" }];
		}),
	);
	const others = new Map(Array.from({ length: kinds }, (_, i) => [`bench.k${i}`, [heldThing(i, 2)]] as const));
	return {
		apply: (grant) => {
			const things = new Map<string, readonly HeldThing[]>(others);
			if (kinds > 0) things.set("bench.k0", [heldThing(0, grant === 0 ? 3 : 2)]);
			parts.apply({ workspace: "w1", things }, table);
		},
		publications: () => publications,
	};
}

/** One tool per granted tick of each held thing, made at each call (as a part that builds its tools does). */
function toolsOf(kind: string, things: readonly HeldThing[]) {
	return things.flatMap(({ granted }) =>
		Array.from({ length: granted.size }, (_, t) =>
			defineTool({
				name: `${kind.replace(".", "_")}_${t}`,
				description: "A bench tool.",
				parameters: obj({}),
				execute: async () => ({ output: [] }),
			}),
		),
	);
}

/** A held thing of kind `i` granted `ticks` ticks (the part reads its id and grant). */
function heldThing(i: number, ticks: number): HeldThing {
	return {
		thing: `t${i}`,
		granted: new Set(Array.from({ length: ticks }, (_, t) => `tick${t}`)),
	} as unknown as HeldThing;
}

/** The heap one installed part keeps: 1,000 kinds, each holding one thing granted two ticks, against none. */
function partHeap(side: (kinds: number) => ApplySide): number {
	const empty = settledHeap();
	const kinds = side(1000);
	kinds.apply(0);
	const full = settledHeap();
	// Kept until measured.
	kinds.publications();
	return (full - empty) / 1000;
}

/** The heap used after a full GC, in KiB. */
function settledHeap(): number {
	gc!();
	gc!();
	return Math.round(process.memoryUsage().heapUsed / 1024);
}

/** The worker rows: a launched server with the bench plugin, `WORKERS` workers, their starts, answers and memory. */
async function workers(): Promise<void> {
	const P4 =
		release === undefined
			? COMMAND
			: [join(release, "install", "node_modules", "@earendil-works", "p4", "dist", "p4.js")];
	const root = await mkdtemp(join(tmpdir(), "p4-bench-harness-"));
	const stub = await startStub(root);
	try {
		const dataDir = join(root, "pi");
		const plugin = join(dataDir, "plugins", "hbench");
		await mkdir(join(dataDir, "plugins"), { recursive: true, mode: 0o700 });
		await cp(fileURLToPath(new URL("./plugins/hbench/", import.meta.url)), plugin, { recursive: true });
		await installAnthropic(plugin);
		const env = {
			...process.env,
			NODE_COMPILE_CACHE: release === undefined ? undefined : join(root, "compile-cache"),
			NODE_EXTRA_CA_CERTS: stub.certificate,
			P4_HBENCH_STUB: stub.url,
		};
		const server = await launchTracked(P4, dataDir, env);
		try {
			const starts: number[] = [];
			const pids: number[] = [];
			for (let i = 0; i < WORKERS; i++) {
				const started = performance.now();
				const answer = await askServer(dataDir, { kind: "command", name: "hbench.start" }, 120_000);
				if (answer.kind !== "answered" || answer.answer.kind !== "answer")
					throw new Error(`bench: ${JSON.stringify(answer)}`);
				starts.push(performance.now() - started);
				pids.push((answer.answer.value as { pid: number }).pid);
			}
			const running = (await childrenOf(server.pid)).filter(({ pid }) => pids.includes(pid));
			if (running.length !== WORKERS) throw new Error(`bench: ${running.length} workers run, not ${WORKERS}`);
			line("worker: start to harness resumed, first (cold)", `${starts[0]!.toFixed(0)} ms`);
			line("worker: start to harness resumed, warm", stats(starts.slice(1)));
			const idle = await Promise.all(pids.map(settled));
			const answered = performance.now();
			await command(dataDir, "hbench.answer");
			line(
				`streamed answer, ${WORKERS} workers at once (stub ~15 s)`,
				`${((performance.now() - answered) / 1000).toFixed(1)} s`,
			);
			const streamed = await Promise.all(pids.map(settled));
			const peaks = new Map(pids.map((pid) => [pid, 0]));
			let bursting = true;
			const sampling = (async () => {
				while (bursting) {
					for (const pid of pids) peaks.set(pid, Math.max(peaks.get(pid)!, await uss(pid)));
					await sleep(250);
				}
			})();
			const burst = performance.now();
			// The peak is sampled through the burst and until every worker settled after it.
			const bursted = await command(dataDir, "hbench.burst")
				.then(() => {
					line(
						`burst of 20 turns, ${WORKERS} workers at once`,
						`${((performance.now() - burst) / 1000).toFixed(1)} s`,
					);
					return Promise.all(pids.map(settled));
				})
				.finally(() => {
					bursting = false;
				});
			await sampling;
			const row = (name: string, kib: readonly number[]) =>
				line(`worker USS, ${name} (median; max of ${kib.length})`, `${mib(median(kib))}; ${mib(Math.max(...kib))}`);
			row("idle, harness open", idle);
			row("after the answer", streamed);
			row("peak in and after the burst", [...peaks.values()]);
			row("after the burst", bursted);
		} finally {
			await server.stop();
		}
	} finally {
		await stub.close();
		await rm(root, { recursive: true, force: true });
	}
}

/**
 * Installs the plugin's one npm dependency in its `node_modules`, as `npm install` would, without the network: pi-ai's
 * Anthropic provider of this checkout, bundled with its SDK into one module (a plugin inlines only what its own
 * `node_modules` holds).
 */
async function installAnthropic(plugin: string): Promise<void> {
	const dir = join(plugin, "node_modules", "@earendil-works", "pi-ai");
	await build({
		entryPoints: [fileURLToPath(new URL("../../../packages/ai/dist/providers/anthropic.js", import.meta.url))],
		outfile: join(dir, "anthropic.js"),
		bundle: true,
		platform: "node",
		format: "esm",
		logLevel: "error",
		// Only its OAuth loader reads the module's URL, a path the bench never takes; a plugin's code has none.
		define: { "import.meta.url": '"file:///hbench/anthropic.js"' },
	});
	const manifest = {
		name: "@earendil-works/pi-ai",
		version: "1.7.0",
		type: "module",
		exports: { "./providers/anthropic": "./anthropic.js" },
	};
	await writeFile(join(dir, "package.json"), JSON.stringify(manifest));
}

/** Runs the bench plugin's command `name` over `dataDir`'s socket; throws unless it answered. */
async function command(dataDir: string, name: string): Promise<void> {
	const answer = await askServer(dataDir, { kind: "command", name }, 600_000);
	if (answer.kind !== "answered" || answer.answer.kind !== "answer")
		throw new Error(`bench: ${JSON.stringify(answer)}`);
}
