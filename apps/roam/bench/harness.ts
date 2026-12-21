// The harness core's numbers (ERNDL-1265), in two parts, every number a metric of the result format
// (`support/result.ts`).
// - Applying a holding, in this process, through Pi Roam's agent parts (`plugins/harness/agent-parts.ts`), with 10
//   kinds each holding one thing whose part gives one tool per granted tick: a grant change of one kind (3 ticks, then
//   2, alternating) timed from the holding's value to its extension installed, the registry's publications per apply,
//   the heap's growth after GC per apply over 1,000 such applies, and the heap one installed part keeps (1,000 kinds
//   against none).
// - Session workers of launched `pi-roam server`s (this checkout's source, or the release with `--release <dir>`), 10
//   at a time, every one from the same release, flags and compile cache: idle without the harness plugin (a release
//   copy without it), with the harness and nothing held, with the bench plugin (`plugins/hbench/`: a model provider
//   whose provider is pi-ai's real Anthropic provider against a local HTTPS stub, `support/stub.ts`, and two tools)
//   loading its provider at start; then with the provider loaded on its first request (`lazyStream`, as the providers
//   plugin's): a worker's start until its harness resumed (the first cold), idle, a streamed answer, a burst of 20
//   turns (two in three with a tool call), V8's heap against the rest after it, and images through the worker's
//   processor (pi-images on the worker's thread: a 3000x2000 and a 4000x3000 PNG, each read at its peak and settled
//   after it, then five 4000x3000 PNGs 35 s apart, two in a quick run, settled after the last; the PNGs made before).
//   Each worker's USS is sampled every 250 ms once its fleet's workers all started, until its run ends, and read
//   settled by p3's memory test's rule (`support/memory.ts`): the old base's memory test (p3's old base,
//   `753bc0bb2:apps/p3/old/test/release/memory.test.ts`), ported: its idle, answer and burst rows, and the settled rows
//   after the images, carry the 55 MiB budget in a release run (`--release`; the images' peaks carry none: the budget
//   is for settled memory), and such a run exits non-zero when a worker passed it
//   (`npm run release:roam:local -- --bench` runs it so). A source run's workers, as `bench:compare` runs them,
//   transpile and load unbundled sources, about twice the USS: no budget. The burst's `read` and `bash` are this bench's stand-ins: the real coding tools
//   (ERNDL-1268, landed without joining it) and a subagent tool (ERNDL-1266) are still to join it.
// A quick run (`PI_ROAM_BENCH_QUICK=1`) applies 100 times and starts 3 workers per fleet instead of 1,000 and 10.
// Run from apps/roam, with Node 26, on an otherwise idle machine:
//   node --conditions=source --disable-warning=ExperimentalWarning bench/harness.ts [--release <dir>]

import { execFile, spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { agentTool, BACKGROUND_CONTEXT as context, plugin, type TableItem } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { createRegistry } from "@earendil-works/pi-roam/v1/worker";
import type {
	HarnessEffects,
	Holding as Held,
	HeldThing,
	ThingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { defineTool } from "@earendil-works/pi-roam/v1/worker/harness";
import { obj } from "@earendil-works/pi-schema";
import { build } from "esbuild";
import { AgentParts } from "../plugins/harness/agent-parts.ts";
import { COMMAND, WORKER_V8_FLAGS } from "../src/install.ts";
import { PROBE } from "../test/support.ts";
import { benchCommand, Fleet } from "./support/fleet.ts";
import { SAMPLE_MS, settled, ussByMapping, workerBudget } from "./support/memory.ts";
import { benchResults, failOverBudget } from "./support/result.ts";
import { startStub } from "./support/stub.ts";

const benchPlugin = plugin("bench");

/** The apply rows' holding: applied with kind 0's grant `grant` (0: 3 ticks, 1: 2), the rest unchanged. */
type Holding = { apply(grant: number): void; publications(): number };

const { release } = parseArgs({ options: { release: { type: "string" } } }).values;

/** Node's arguments that run `pi-roam`: the release installed in `--release`, else this checkout's source. */
const ROAM =
	release === undefined
		? COMMAND
		: [join(release, "install", "node_modules", "@earendil-works", "pi-roam", "dist", "pi-roam.js")];
console.log(
	`Pi Roam from ${release === undefined ? "source" : `the release in ${release}`}, Node ${process.versions.node}`,
);

const results = benchResults("harness");

/** How many applies the apply rows time, and how many workers the worker rows start. */
const APPLIES = results.runs(1000, 100);
const WORKERS = results.runs(10, 3);

/** The memory test's rows' budget: 55 MiB in a release run, none from source (`workerBudget`). */
const BUDGET = workerBudget(release);

// The heap rows read after full collections, as `bench:compare` runs the bench without flags.
setFlagsFromString("--expose-gc");
const gc = runInNewContext("gc") as () => void;

// The rows keep their "p4: " prefix, the names earlier results carry, so `bench:compare` still pairs them.
{
	const times: number[] = [];
	const heap: number[] = [];
	const kinds = holding(10);
	kinds.apply(1);
	const before = kinds.publications();
	for (let i = 0; i < APPLIES; i++) {
		const started = performance.now();
		kinds.apply(i % 2);
		times.push(performance.now() - started);
		if (i === 0 || i === APPLIES - 1) heap.push(settledHeap());
	}
	results.time("p4: a grant change of 1 of 10 kinds, applied", times.slice(1), { cold: times[0]! });
	results.count("p4: publications per apply", [(kinds.publications() - before) / APPLIES]);
	results.perOperation("p4: heap after GC, growth per apply", [(heap.at(-1)! - heap[0]!) / APPLIES]);
	results.size("p4: heap one installed part keeps", [partHeap()]);
}

/** The agent parts over `kinds` kinds, as a `Holding`. */
function holding(kinds: number): Holding {
	const registry = createRegistry();
	let publications = 0;
	registry.subscribe(() => publications++);
	// The parts here give no effect and read no object of the session: nothing reads the effects' harness or the pair.
	const parts = new AgentParts(
		{
			registry,
			session: ids.session("s1"),
			own: { before: [], after: [] },
			plugins: new Map(),
			effects: {} as HarnessEffects,
			composed: () => {},
			readyMs: 10_000,
		},
		context,
	);
	// Live references as the harness reads them (their state), standing in for a session's objects.
	const LIVE = { value: { kind: "live" } };
	const pair = { here: { state: LIVE }, agent: { state: LIVE } } as Pick<Held, "here" | "agent">;
	const table = new Map(
		Array.from({ length: kinds }, (_, i): [string, TableItem<ThingHarness>] => {
			const kind = benchPlugin.id(`k${i}`);
			const part = (things: readonly HeldThing[]) => ({ tools: toolsOf(kind, things) });
			const { info } = benchPlugin.thing(`k${i}`, { version: 1, ticks: {} });
			return [info.name, { value: { kind: info.name, info, part }, plugin: "bench" }];
		}),
	);
	const tables = { parts: table, interfaces: new Map(), tools: new Map(), owners: {} };
	const others = new Map(Array.from({ length: kinds }, (_, i) => [`bench.k${i}`, [heldThing(i, 2)]] as const));
	return {
		apply: (grant) => {
			const things = new Map<string, readonly HeldThing[]>(others);
			if (kinds > 0) things.set("bench.k0", [heldThing(0, grant === 0 ? 3 : 2)]);
			parts.apply({ ...pair, things }, tables);
		},
		publications: () => publications,
	};
}

/** One tool per granted tick of each held thing, made at each call (as a part that builds its tools does). */
function toolsOf(kind: string, things: readonly HeldThing[]) {
	return things.flatMap(({ granted }) =>
		Array.from({ length: granted.size }, (_, t) =>
			defineTool({
				name: agentTool(kind, `t${t}`),
				description: "A bench tool.",
				parameters: obj({}),
				// A kind tool, behind code mode: it declares what scripts get back.
				structuredOutputSchema: obj({}),
				execute: async () => ({ output: [], structuredOutput: {} }),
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
function partHeap(): number {
	const empty = settledHeap();
	const kinds = holding(1000);
	kinds.apply(0);
	const full = settledHeap();
	// Kept until measured.
	kinds.publications();
	return (full - empty) / 1000;
}

/** The heap used after a full GC, in bytes. */
function settledHeap(): number {
	gc();
	gc();
	return process.memoryUsage().heapUsed;
}

/** The probe plugin (the harness open, nothing held) and the bench plugin with its request code. */
const PROBE_PLUGIN = { name: "probe", dir: PROBE };
const HBENCH = {
	name: "hbench",
	dir: fileURLToPath(new URL("./plugins/hbench/", import.meta.url)),
	prepare: writeRequestCode,
};

/**
 * The worker rows, every one from the same release (or checkout), the same flags and one compile cache, `WORKERS`
 * workers each: an idle worker without the harness plugin (the release copied with `plugins/harness` removed: the
 * skeleton's worker), with the harness and nothing held (the probe plugin only), with the bench plugin's provider
 * loaded at start; then the full run with the provider loaded on its first request: idle, a streamed answer, a burst,
 * what V8 holds against the rest after it, the images (their peaks, then settled). Every worker's USS is sampled
 * every 250 ms from the moment its fleet's workers all started (after their starts) to its run's end: the peaks cover
 * idle, the stream, the burst and the image, not the starts.
 */
async function workers(): Promise<void> {
	const root = await mkdtemp(join(tmpdir(), "pi-roam-bench-harness-"));
	const stub = await startStub(root);
	const env = {
		...process.env,
		NODE_COMPILE_CACHE: release === undefined ? undefined : join(root, "compile-cache"),
		NODE_EXTRA_CA_CERTS: stub.certificate,
		PI_ROAM_HBENCH_STUB: stub.url,
		PI_ROAM_HBENCH_PROVIDER: undefined,
	};
	try {
		if (release !== undefined) {
			const fleet = await Fleet.start(
				await withoutHarness(release, root),
				join(root, "bare"),
				PROBE_PLUGIN,
				env,
				WORKERS,
			);
			await fleet.run(async () =>
				results.memory("worker, idle, no harness plugin (the skeleton's worker)", await fleet.settled(), BUDGET),
			);
		}
		const alone = await Fleet.start(ROAM, join(root, "alone"), PROBE_PLUGIN, env, WORKERS);
		await alone.run(async () =>
			results.memory("worker, idle, the harness open, nothing held", await alone.settled(), BUDGET),
		);
		const eager = await Fleet.start(
			ROAM,
			join(root, "eager"),
			HBENCH,
			{ ...env, PI_ROAM_HBENCH_PROVIDER: "eager" },
			WORKERS,
		);
		await eager.run(async () =>
			results.memory("worker, idle, the bench plugin, its provider loaded at start", await eager.settled(), BUDGET),
		);
		const fleet = await Fleet.start(ROAM, join(root, "lazy"), HBENCH, env, WORKERS);
		await fleet.run(() => memoryTest(fleet));
		await processorAlone();
		// p3's old base, as its memory test recorded it (4 workers, with the coding tools, a subagent tool, two
		// providers and telemetry; not rerunnable, p3 is removed): printed beside the rows, not a metric.
		console.log(
			"p3's old base, recorded: idle 17.9, after the answer 28.6, burst peak 41.4, after the burst 33.8 MiB",
		);
	} finally {
		await stub.close();
		await rm(root, { recursive: true, force: true });
	}
}

/**
 * The repeated images' bursts (one 4000x3000 PNG each; 2 in a quick run), and how far apart they start: well past the
 * instance's 1 s, so each burst has its own.
 */
const REPEATED_BURSTS = results.runs(5, 2);
const BURSTS_APART_MS = 35_000;

/**
 * The memory test on `fleet` (the provider loaded on its first request): its starts, idle, a streamed answer, a burst,
 * what V8 holds against the rest after it, then two images and repeated ones. The memory test's phases (idle, the
 * answer, the burst) and the settled memory after the images carry the budget; an image's peak, inside its tool call,
 * doesn't.
 */
async function memoryTest(fleet: Fleet): Promise<void> {
	results.time("worker: start to harness resumed", fleet.starts.slice(1), { cold: fleet.starts[0]! });
	results.memory(
		"worker, idle, the bench plugin, its provider loaded on the first request",
		await fleet.settled(),
		BUDGET,
	);
	const answering = Date.now();
	results.memory("worker, peak while idle", fleet.peaks(0, answering), BUDGET);
	await benchCommand(fleet.dataDir, "hbench.answer");
	results.time("a streamed answer, every worker at once (the stub's about 15 s)", [Date.now() - answering]);
	const answered = await fleet.settled();
	const bursting = Date.now();
	results.memory("worker, peak in the answer and until settled after it", fleet.peaks(answering, bursting), BUDGET);
	results.memory("worker, after the answer", answered, BUDGET);
	await benchCommand(fleet.dataDir, "hbench.burst");
	results.time("a burst of 20 turns, every worker at once", [Date.now() - bursting]);
	const bursted = await fleet.settled();
	results.memory("worker, peak in the burst and until settled after it", fleet.peaks(bursting), BUDGET);
	results.memory("worker, after the burst", bursted, BUDGET);
	await heapAndNative(fleet, "after the burst", bursted);
	results.memory("worker, peak in idle, the answer and the burst", fleet.peaks(0), BUDGET);
	// The PNGs made first, settled after: no image row counts the bench making one.
	await benchCommand(fleet.dataDir, "hbench.make-images");
	await fleet.settled();
	// Each image's library instance goes a second after it and is collected then (`src/worker.ts`): settled within 40 s.
	let after: number[] = [];
	for (const [name, size] of [
		["hbench.image", "3000x2000"],
		["hbench.large-image", "4000x3000"],
	] as const) {
		const imaging = Date.now();
		await benchCommand(fleet.dataDir, name);
		const imaged = Date.now();
		after = await fleet.settled(imaged, imaged + 40_000);
		results.memory(`worker, peak while a ${size} PNG is prepared`, fleet.peaks(imaging, imaged + SAMPLE_MS));
		results.memory(`worker, after the ${size} PNG (settled, or at 40 s)`, after, BUDGET);
	}
	// Bursts apart, each with its own instance: a dropped one left uncollected would pile up here.
	const repeating = Date.now();
	for (let burst = 0; burst < REPEATED_BURSTS; burst++) {
		const imaging = Date.now();
		await benchCommand(fleet.dataDir, "hbench.large-image");
		if (burst < REPEATED_BURSTS - 1) await sleep(imaging + BURSTS_APART_MS - Date.now());
	}
	const imaged = Date.now();
	after = await fleet.settled(imaged, imaged + 40_000);
	results.memory("worker, peak in repeated 4000x3000 PNGs, 35 s apart", fleet.peaks(repeating, imaged + SAMPLE_MS));
	results.memory(
		"worker, after repeated 4000x3000 PNGs, 35 s apart (settled after the last, or at 40 s)",
		after,
		BUDGET,
	);
	await heapAndNative(fleet, "after the images", after);
	results.memory("worker, peak in any phase, the images' included", fleet.peaks(0));
}

/**
 * Durable's image processor alone (every worker makes one at its start, `src/worker.ts`): bare Node processes with the
 * worker's V8 flags, 5 that make one and 5 that don't, each read settled; nothing of the library loads before a first
 * image.
 */
async function processorAlone(): Promise<void> {
	const cwd = release === undefined ? fileURLToPath(new URL("..", import.meta.url)) : join(release, "install");
	const flags = release === undefined ? ["--conditions=source", ...WORKER_V8_FLAGS] : WORKER_V8_FLAGS;
	// Each process ends by itself after 90 s, whatever happens to the bench.
	const idle = "setTimeout(() => process.exit(0), 90_000);";
	const made = `const { createNodePiImages } = await import("@earendil-works/pi-durable/images/pi-images/node"); globalThis.images = await createNodePiImages({ worker: false }); ${idle}`;
	for (const [name, code] of [
		["a bare Node process with the worker's flags, idle", idle],
		["the same, Durable's image processor made", made],
	] as const) {
		const children = Array.from({ length: 5 }, () =>
			spawn(process.execPath, [...flags, "--input-type=module", "-e", code], { cwd, stdio: "ignore" }),
		);
		try {
			results.memory(name, await Promise.all(children.map(({ pid }) => settled(pid!))));
		} finally {
			for (const child of children) child.kill();
		}
	}
}

/** What V8 holds against the rest of each worker's USS (`readings`, bytes, read `when`), each worker a value. */
async function heapAndNative(fleet: Fleet, when: string, readings: readonly number[]): Promise<void> {
	// The bench plugin's answer: one entry per worker (`HeapUse` with its pid), in bytes.
	const heaps = (await benchCommand(fleet.dataDir, "hbench.heap")) as {
		pid: number;
		used: number;
		physical: number;
		malloced: number;
		external: number;
	}[];
	const mappings = await Promise.all(fleet.pids.map(ussByMapping));
	results.memory(
		`worker, ${when}: V8 heap, resident`,
		heaps.map((h) => h.physical),
	);
	results.memory(
		`worker, ${when}: V8 heap, live`,
		heaps.map((h) => h.used),
	);
	results.memory(
		`worker, ${when}: V8's own malloc`,
		heaps.map((h) => h.malloced),
	);
	results.memory(
		`worker, ${when}: external`,
		heaps.map((h) => h.external),
	);
	results.memory(
		`worker, ${when}: USS in glibc's arena`,
		mappings.map((m) => m.arena),
	);
	results.memory(
		`worker, ${when}: USS anonymous`,
		mappings.map((m) => m.anonymous),
	);
	results.memory(
		`worker, ${when}: USS file-backed`,
		mappings.map((m) => m.files),
	);
	results.memory(
		`worker, ${when}: native (USS less V8's resident heap)`,
		fleet.pids.map((pid, i) => readings[i]! - (heaps.find((h) => h.pid === pid)?.physical ?? 0)),
	);
}

/**
 * The release in `release` copied into `root` without the harness plugin (hard links: no copy of its bytes), for the
 * worker without the harness; the command that runs it.
 */
async function withoutHarness(release: string, root: string): Promise<string[]> {
	const copy = join(root, "release-without-harness");
	await run("cp", ["-al", join(release, "install"), copy]);
	await rm(join(copy, "node_modules", "@earendil-works", "pi-roam", "plugins", "harness"), { recursive: true });
	return [join(copy, "node_modules", "@earendil-works", "pi-roam", "dist", "pi-roam.js")];
}

/** Runs `command` with `args`, at most 120 s; throws unless it exits 0. */
function run(command: string, args: readonly string[]): Promise<void> {
	return new Promise((resolve, reject) =>
		execFile(command, args, { timeout: 120_000 }, (error) => (error === null ? resolve() : reject(error))),
	);
}

/**
 * Writes the bench plugin's request code (`plugins/hbench/worker.ts`): pi-ai's Anthropic provider of this checkout,
 * bundled with its SDK into one CommonJS file of the plugin, outside its script, which the worker loads with Node on
 * the first request (or at start for the eager row).
 */
async function writeRequestCode(plugin: string): Promise<void> {
	await build({
		entryPoints: [fileURLToPath(new URL("../../../packages/ai/dist/providers/anthropic.js", import.meta.url))],
		outfile: join(plugin, "request-code.cjs"),
		bundle: true,
		platform: "node",
		format: "cjs",
		logLevel: "error",
		// Only its OAuth loader reads the module's URL, a path the bench never takes.
		define: { "import.meta.url": '"file:///hbench/request-code.cjs"' },
	});
}

// Last: the worker rows use the class and constants above, initialized once the module ran to here.
await workers();
await results.write();
// A release run fails when a worker passed its budget, its JSON written for a look; a source run declares none.
failOverBudget(results);
