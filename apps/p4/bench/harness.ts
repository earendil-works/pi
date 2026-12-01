// The harness core's numbers (ERNDL-1265), in two parts, every number a metric of the result format
// (`support/result.ts`).
// - Applying a holding, in this process, p4's agent parts (`plugins/harness/agent-parts.ts`) against p3's (main's,
//   `support/harness-p3-side.ts`), with 10 kinds each holding one thing whose part gives one tool per granted tick: a
//   grant change of one kind (3 ticks, then 2, alternating) timed from the holding's value to its extension installed,
//   the registry's publications per apply, the heap's growth after GC per apply over 1,000 such applies, and the heap
//   one installed part keeps (1,000 kinds against none).
// - Session workers of launched `p4 server`s (this checkout's source, or the release with `--release <dir>`), 10 at a
//   time, every one from the same release, flags and compile cache: idle without the harness plugin (a release copy
//   without it), with the harness and nothing held, with the bench plugin (`plugins/hbench/`: a model provider whose
//   provider is pi-ai's real Anthropic provider against a local HTTPS stub, `support/stub.ts`, and two tools) loading
//   its provider at start; then with the provider loaded on its first request (`lazyStream`, as the providers
//   plugin's): a worker's start until its harness resumed (the first cold), idle, a streamed answer, a burst of 20
//   turns (two in three with a tool call), V8's heap against the rest after it, and images through the worker's
//   processor (pi-images on the worker's thread: a 3000x2000 and a 4000x3000 PNG, each read at its peak and settled
//   after it, then five 4000x3000 PNGs 35 s apart, two in a quick run, settled after the last; the PNGs made before).
//   Each worker's USS is sampled every 250 ms once its fleet's workers all started, until its run ends, and read
//   settled by p3's memory test's rule (`support/memory.ts`): the memory test of performance.md (p3's old base,
//   `753bc0bb2:apps/p3/old/test/release/memory.test.ts`), ported: its idle, answer and burst rows, and the settled
//   rows after the images, carry the 55 MiB budget in a release run (`--release`; the images' peaks carry none: the
//   budget is for settled memory), and such a run exits non-zero when a worker passed it
//   (`npm run release:p4:local -- --bench` runs it so). A source run's workers, as `bench:compare` runs them,
//   transpile and load unbundled sources, about twice the USS: no budget. The coding tools and a subagent tool join it
//   with ERNDL-1268 and ERNDL-1266.
// A quick run (`P4_BENCH_QUICK=1`) applies 100 times and starts 3 workers per fleet instead of 1,000 and 10.
// Run from apps/p4, with Node 26, through heavy.sh bench:
//   node --conditions=source --disable-warning=ExperimentalWarning bench/harness.ts [--release <dir>]

import { execFile, spawn } from "node:child_process";
import { cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { BACKGROUND_CONTEXT as context, defineThing, type TableItem } from "@earendil-works/p4/v1";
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
import { COMMAND, WORKER_V8_FLAGS } from "../src/install.ts";
import { askServer } from "../src/local-socket.ts";
import { childrenOf, type Launched, PROBE } from "../test/support.ts";
import { p3Side } from "./support/harness-p3-side.ts";
import { launchTracked } from "./support/launched.ts";
import { isSettled, SAMPLE_MS, type Sample, settled, uss, ussByMapping, workerBudget } from "./support/memory.ts";
import { benchResults, failOverBudget } from "./support/result.ts";
import { startStub } from "./support/stub.ts";

/** One side of the apply rows: a holding applied with kind 0's grant `grant` (0: 3 ticks, 1: 2), the rest unchanged. */
export type ApplySide = { apply(grant: number): void; publications(): number };

const { release } = parseArgs({ options: { release: { type: "string" } } }).values;

/** Node's arguments that run `p4`: the release installed in `--release`, else this checkout's source. */
const P4 =
	release === undefined
		? COMMAND
		: [join(release, "install", "node_modules", "@earendil-works", "p4", "dist", "p4.js")];
console.log(`p4 from ${release === undefined ? "source" : `the release in ${release}`}, Node ${process.versions.node}`);

const results = benchResults("harness");

/** How many applies the apply rows time, and how many workers the worker rows start. */
const APPLIES = results.runs(1000, 100);
const WORKERS = results.runs(10, 3);

/** The memory test's rows' budget: 55 MiB in a release run, none from source (`workerBudget`). */
const BUDGET = workerBudget(release);

// The heap rows read after full collections, as `bench:compare` runs the bench without flags.
setFlagsFromString("--expose-gc");
const gc = runInNewContext("gc") as () => void;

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
		if (i === 0 || i === APPLIES - 1) heap.push(settledHeap());
	}
	results.time(`${name}: a grant change of 1 of 10 kinds, applied`, times.slice(1), { cold: times[0]! });
	results.count(`${name}: publications per apply`, [(kinds.publications() - before) / APPLIES]);
	results.perOperation(`${name}: heap after GC, growth per apply`, [(heap.at(-1)! - heap[0]!) / APPLIES]);
	results.size(`${name}: heap one installed part keeps`, [partHeap(side)]);
}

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
			const { info } = defineThing(kind, { version: 1, ticks: {} });
			return [kind, { value: { kind, info, part }, plugin: "bench" }];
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

/** The heap used after a full GC, in bytes. */
function settledHeap(): number {
	gc();
	gc();
	return process.memoryUsage().heapUsed;
}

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
	const root = await mkdtemp(join(tmpdir(), "p4-bench-harness-"));
	const stub = await startStub(root);
	const env = {
		...process.env,
		NODE_COMPILE_CACHE: release === undefined ? undefined : join(root, "compile-cache"),
		NODE_EXTRA_CA_CERTS: stub.certificate,
		P4_HBENCH_STUB: stub.url,
		P4_HBENCH_PROVIDER: undefined,
	};
	try {
		if (release !== undefined) {
			const fleet = await Fleet.start(await withoutHarness(release, root), join(root, "bare"), "probe", env);
			await fleet.run(async () =>
				results.memory("worker, idle, no harness plugin (the skeleton's worker)", await fleet.settled(), BUDGET),
			);
		}
		const alone = await Fleet.start(P4, join(root, "alone"), "probe", env);
		await alone.run(async () =>
			results.memory("worker, idle, the harness open, nothing held", await alone.settled(), BUDGET),
		);
		const eager = await Fleet.start(P4, join(root, "eager"), "hbench", { ...env, P4_HBENCH_PROVIDER: "eager" });
		await eager.run(async () =>
			results.memory("worker, idle, the bench plugin, its provider loaded at start", await eager.settled(), BUDGET),
		);
		const fleet = await Fleet.start(P4, join(root, "lazy"), "hbench", env);
		await fleet.run(() => memoryTest(fleet));
		await processorAlone();
		// p3's old base, as performance.md records its memory test (4 workers, with the coding tools, a subagent tool, two
		// providers and telemetry; not rerunnable on today's p3): printed beside the rows, not a metric.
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
	await command(fleet.dataDir, "hbench.answer");
	results.time("a streamed answer, every worker at once (the stub's about 15 s)", [Date.now() - answering]);
	const answered = await fleet.settled();
	const bursting = Date.now();
	results.memory("worker, peak in the answer and until settled after it", fleet.peaks(answering, bursting), BUDGET);
	results.memory("worker, after the answer", answered, BUDGET);
	await command(fleet.dataDir, "hbench.burst");
	results.time("a burst of 20 turns, every worker at once", [Date.now() - bursting]);
	const bursted = await fleet.settled();
	results.memory("worker, peak in the burst and until settled after it", fleet.peaks(bursting), BUDGET);
	results.memory("worker, after the burst", bursted, BUDGET);
	await heapAndNative(fleet, "after the burst", bursted);
	results.memory("worker, peak in idle, the answer and the burst", fleet.peaks(0), BUDGET);
	// The PNGs made first, settled after: no image row counts the bench making one.
	await command(fleet.dataDir, "hbench.make-images");
	await fleet.settled();
	// Each image's library instance goes a second after it and is collected then (`src/worker.ts`): settled within 40 s.
	let after: number[] = [];
	for (const [name, size] of [
		["hbench.image", "3000x2000"],
		["hbench.large-image", "4000x3000"],
	] as const) {
		const imaging = Date.now();
		await command(fleet.dataDir, name);
		const imaged = Date.now();
		after = await fleet.settled(imaged, imaged + 40_000);
		results.memory(`worker, peak while a ${size} PNG is prepared`, fleet.peaks(imaging, imaged + SAMPLE_MS));
		results.memory(`worker, after the ${size} PNG (settled, or at 40 s)`, after, BUDGET);
	}
	// Bursts apart, each with its own instance: a dropped one left uncollected would pile up here.
	const repeating = Date.now();
	for (let burst = 0; burst < REPEATED_BURSTS; burst++) {
		const imaging = Date.now();
		await command(fleet.dataDir, "hbench.large-image");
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
	const answer = await askServer(fleet.dataDir, { kind: "command", name: "hbench.heap" }, 60_000);
	if (answer.kind !== "answered" || answer.answer.kind !== "answer")
		throw new Error(`bench: ${JSON.stringify(answer)}`);
	// The bench plugin's answer: one entry per worker (`HeapUse` with its pid), in bytes.
	const heaps = answer.answer.value as {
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
	await rm(join(copy, "node_modules", "@earendil-works", "p4", "plugins", "harness"), { recursive: true });
	return [join(copy, "node_modules", "@earendil-works", "p4", "dist", "p4.js")];
}

/** Runs `command` with `args`, at most 120 s; throws unless it exits 0. */
function run(command: string, args: readonly string[]): Promise<void> {
	return new Promise((resolve, reject) =>
		execFile(command, args, { timeout: 120_000 }, (error) => (error === null ? resolve() : reject(error))),
	);
}

/**
 * One launched server with `WORKERS` session workers, each worker's USS sampled every 250 ms from when all started
 * until its run ends.
 */
class Fleet {
	readonly dataDir: string;
	readonly pids: readonly number[];
	/** Each worker's start until its answer (the probe's object live, the bench's harness resumed), ms. */
	readonly starts: readonly number[];
	readonly #server: Launched;
	readonly #samples: Map<number, Sample[]>;
	#sampling = true;
	readonly #sampled: Promise<void>;

	private constructor(server: Launched, dataDir: string, pids: readonly number[], starts: readonly number[]) {
		this.#server = server;
		this.dataDir = dataDir;
		this.pids = pids;
		this.starts = starts;
		this.#samples = new Map(pids.map((pid) => [pid, []]));
		this.#sampled = this.#sample();
	}

	/** Launches `command` on `dataDir` with plugin `plugin` and starts `WORKERS` workers through its command. */
	static async start(
		command: readonly string[],
		dataDir: string,
		plugin: "probe" | "hbench",
		env: NodeJS.ProcessEnv,
	): Promise<Fleet> {
		await mkdir(join(dataDir, "plugins"), { recursive: true, mode: 0o700 });
		const into = join(dataDir, "plugins", plugin);
		if (plugin === "probe") await cp(PROBE, into, { recursive: true });
		else {
			await cp(fileURLToPath(new URL("./plugins/hbench/", import.meta.url)), into, { recursive: true });
			await writeRequestCode(into);
		}
		const server = await launchTracked(command, dataDir, env);
		try {
			const starts: number[] = [];
			const pids: number[] = [];
			for (let i = 0; i < WORKERS; i++) {
				const started = performance.now();
				const answer = await askServer(dataDir, { kind: "command", name: `${plugin}.start` }, 120_000);
				if (answer.kind !== "answered" || answer.answer.kind !== "answer")
					throw new Error(`bench: ${JSON.stringify(answer)}`);
				starts.push(performance.now() - started);
				pids.push((answer.answer.value as { pid: number }).pid);
			}
			const running = (await childrenOf(server.pid)).filter(({ pid }) => pids.includes(pid));
			if (running.length !== WORKERS) throw new Error(`bench: ${running.length} workers run, not ${WORKERS}`);
			return new Fleet(server, dataDir, pids, starts);
		} catch (error) {
			await server.stop();
			throw error;
		}
	}

	/** Runs `fn`, then stops sampling and the server, whether `fn` returned or threw. */
	async run(fn: () => Promise<void>): Promise<void> {
		try {
			await fn();
		} finally {
			this.#sampling = false;
			await this.#sampled;
			await this.#server.stop();
		}
	}

	/**
	 * Every worker's USS (bytes) once all settled since `since` (`isSettled`), or the last samples at `by`, whichever
	 * comes first.
	 */
	async settled(since = Date.now(), by = Number.POSITIVE_INFINITY): Promise<number[]> {
		for (;;) {
			await sleep(SAMPLE_MS);
			const now = Date.now();
			if (now >= by || this.pids.every((pid) => isSettled(this.#samples.get(pid)!, since, now)))
				return this.pids.map((pid) => this.#samples.get(pid)!.at(-1)!.bytes);
		}
	}

	/** Each worker's highest sample (bytes) from `from` until `to` (on, without it). */
	peaks(from: number, to = Number.POSITIVE_INFINITY): number[] {
		return this.pids.map((pid) =>
			this.#samples
				.get(pid)!
				.reduce((peak, { t, bytes }) => (t >= from && t < to ? Math.max(peak, bytes) : peak), 0),
		);
	}

	/** Samples every worker each `SAMPLE_MS` while the run lasts. */
	async #sample(): Promise<void> {
		while (this.#sampling) {
			for (const pid of this.pids) this.#samples.get(pid)!.push({ t: Date.now(), bytes: await uss(pid) });
			await sleep(SAMPLE_MS);
		}
	}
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

/** Runs the bench plugin's command `name` over `dataDir`'s socket; throws unless it answered. */
async function command(dataDir: string, name: string): Promise<void> {
	const answer = await askServer(dataDir, { kind: "command", name }, 600_000);
	if (answer.kind !== "answered" || answer.answer.kind !== "answer")
		throw new Error(`bench: ${JSON.stringify(answer)}`);
}

// Last: the worker rows use the class and constants above, initialized once the module ran to here.
await workers();
await results.write();
// A release run fails when a worker passed its budget, its JSON written for a look; a source run declares none.
failOverBudget(results);
