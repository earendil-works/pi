// The harness core's numbers (ERNDL-1265), in two parts.
// - Applying a holding, in this process, p4's agent parts (`plugins/harness/agent-parts.ts`) against p3's (main's,
//   `harness-p3-side.ts`), with 10 kinds each holding one thing whose part gives one tool per granted tick: a grant
//   change of one kind (3 ticks, then 2, alternating) timed from the holding's value to its extension installed, the
//   registry's publications per apply, the heap after GC over 1,000 such applies, and the heap one installed part keeps
//   (100 kinds against none).
// - Session workers of launched `p4 server`s (this checkout's source, or the release with `--release <dir>`), 10 at a
//   time, every one from the same release, flags and compile cache: idle without the harness plugin (a release copy
//   without it), with the harness and nothing held, with the bench plugin (`plugins/hbench/`: a model provider whose provider is
//   pi-ai's real Anthropic provider against a local HTTPS stub, `stub.ts`, and two tools) loading its provider at start;
//   then with the provider loaded on its first request (`lazyStream`, as the providers plugin's): a worker's start until
//   its harness resumed (the first cold), idle, a streamed answer, a burst of 20 turns (two in three with a tool call),
//   V8's heap against the rest after it, and an image through the worker's processor (Photon's thread alive, then
//   gone). Each worker's USS is sampled every 250 ms once its fleet's workers all started, until its run ends, and read
//   settled by p3's memory test's rule (`measure.ts`): the memory test of performance.md (p3's old base,
//   `753bc0bb2:apps/p3/old/test/release/memory.test.ts`), ported: it fails when a worker passes its 55 MiB budget in
//   idle, the answer or the burst (the image's peak a row of its own); the coding tools and a subagent tool join it
//   with ERNDL-1268 and ERNDL-1266.
// Run from apps/p4, with Node 26, through heavy.sh bench:
//   node --expose-gc --conditions=source --disable-warning=ExperimentalWarning bench/harness.ts [--release <dir>]

import { execFile, spawn } from "node:child_process";
import { cp, mkdir, mkdtemp, rm } from "node:fs/promises";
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
import { COMMAND, WORKER_V8_FLAGS } from "../src/install.ts";
import { askServer } from "../src/local-socket.ts";
import { childrenOf, type Launched, PROBE } from "../test/support.ts";
import { p3Side } from "./harness-p3-side.ts";
import { launchTracked } from "./launched.ts";
import {
	isSettled,
	line,
	median,
	mib,
	SAMPLE_MS,
	type Sample,
	settled,
	stats,
	uss,
	ussByMapping,
	withinBudget,
} from "./measure.ts";
import { startStub } from "./stub.ts";

/** One side of the apply rows: a holding applied with kind 0's grant `grant` (0: 3 ticks, 1: 2), the others unchanged. */
export type ApplySide = { apply(grant: number): void; publications(): number };

const { release } = parseArgs({ options: { release: { type: "string" } } }).values;

/** Node's arguments that run `p4`: the release installed in `--release`, else this checkout's source. */
const P4 =
	release === undefined
		? COMMAND
		: [join(release, "install", "node_modules", "@earendil-works", "p4", "dist", "p4.js")];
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

/**
 * p3's old base, as performance.md records its memory test (4 workers, with the coding tools, a subagent tool, two
 * providers and telemetry; not rerunnable on today's p3): idle, after the answer, burst peak, after the burst (MiB).
 */
const P3_RECORDED = { idle: 17.9, answered: 28.6, burstPeak: 41.4, bursted: 33.8 };

/** The budget: no session worker's USS above it, in any phase (performance.md). */
const BUDGET_MIB = 55;

/**
 * The worker rows, every one from the same release (or checkout), the same flags and one compile cache, `WORKERS`
 * workers each: an idle worker without the harness plugin (the release copied with `plugins/harness` removed: the
 * skeleton's worker), with the harness and nothing held (the probe plugin only), with the bench plugin's provider
 * loaded at start; then the full run with the provider loaded on its first request: idle, a streamed answer, a burst,
 * what V8 holds against the rest after it, an image (Photon's thread alive, then gone). Every worker's USS is sampled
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
		if (release === undefined) line("worker USS, idle, no harness", "measured from a release only (--release)");
		else {
			const fleet = await Fleet.start(await withoutHarness(release, root), join(root, "bare"), "probe", env);
			await fleet.run(async () => row("idle, no harness plugin (the skeleton's worker)", await fleet.settled()));
		}
		const alone = await Fleet.start(P4, join(root, "alone"), "probe", env);
		await alone.run(async () => row("idle, the harness open, nothing held", await alone.settled()));
		const eager = await Fleet.start(P4, join(root, "eager"), "hbench", { ...env, P4_HBENCH_PROVIDER: "eager" });
		await eager.run(async () => row("idle, the bench plugin, its provider loaded at start", await eager.settled()));
		const fleet = await Fleet.start(P4, join(root, "lazy"), "hbench", env);
		await fleet.run(() => memoryTest(fleet));
		await processorAlone();
		const p3 = P3_RECORDED;
		line(
			"p3's old base, recorded (performance.md)",
			`idle ${p3.idle}, after the answer ${p3.answered}, burst peak ${p3.burstPeak}, after the burst ${p3.bursted} MiB`,
		);
	} finally {
		await stub.close();
		await rm(root, { recursive: true, force: true });
	}
}

/** Prints a row of every worker's USS (KiB): the median and the highest. */
function row(name: string, kib: readonly number[]): void {
	line(`worker USS, ${name} (median; max of ${kib.length})`, `${mib(median(kib))}; ${mib(Math.max(...kib))}`);
}

/**
 * The memory test on `fleet` (the provider loaded on its first request): its starts, idle, a streamed answer, a burst,
 * what V8 holds against the rest after it, then an image (Photon's thread alive, then gone); the budget over the memory
 * test's phases and with the image.
 */
async function memoryTest(fleet: Fleet): Promise<void> {
	line("worker: start to harness resumed, first (cold)", `${fleet.starts[0]!.toFixed(0)} ms`);
	line("worker: start to harness resumed, warm", stats(fleet.starts.slice(1)));
	row("idle, the bench plugin, its provider loaded on the first request", await fleet.settled());
	const answering = Date.now();
	const idle = fleet.peaks(0, answering);
	await command(fleet.dataDir, "hbench.answer");
	line(`streamed answer, ${WORKERS} workers at once (stub ~15 s)`, seconds(answering));
	const answered = await fleet.settled();
	const bursting = Date.now();
	const answer = fleet.peaks(answering, bursting);
	row("peak in the answer and until settled after it", answer);
	row("after the answer", answered);
	await command(fleet.dataDir, "hbench.burst");
	line(`burst of 20 turns, ${WORKERS} workers at once`, seconds(bursting));
	const bursted = await fleet.settled();
	const burst = fleet.peaks(bursting);
	row("peak in the burst and until settled after it", burst);
	row("after the burst", bursted);
	await heapAndNative(fleet, "after the burst", bursted);
	// The memory test's phases end here (p3's: idle, an answer, a burst); the image comes on top.
	const tested = fleet.peaks(0);
	row("peak in idle, the answer and the burst", tested);
	const imaging = Date.now();
	await command(fleet.dataDir, "hbench.image");
	const imaged = Date.now();
	row("peak while the image is prepared (Photon's thread starting)", fleet.peaks(imaging));
	// Photon's thread exits 30 s after its last image: read settled before that, then once it exited.
	row("while Photon's thread lives (settled, or at 25 s)", await fleet.settled(imaged, imaged + 25_000));
	await sleep(Math.max(0, imaged + 31_000 - Date.now()));
	const exited = await fleet.settled();
	row("after Photon's thread exited", exited);
	await heapAndNative(fleet, "after Photon's thread exited", exited);
	const peaks = fleet.peaks(0);
	row("peak in any phase, the image's included", peaks);
	const within = (kib: readonly number[]) => (Math.max(...kib) / 1024 > BUDGET_MIB ? "EXCEEDED" : "within");
	line(`the ${BUDGET_MIB} MiB budget, the memory test's phases`, within(tested));
	line(`the ${BUDGET_MIB} MiB budget, with an image`, within(peaks));
	// The memory test fails over the budget in its phases; the image's row stays a measurement (its policy is open).
	const { pids } = fleet;
	withinBudget(
		[
			{ phase: "idle", pids, kib: idle },
			{ phase: "the answer", pids, kib: answer },
			{ phase: "the burst", pids, kib: burst },
		],
		BUDGET_MIB,
	);
}

/**
 * Durable's image processor alone (every worker makes one at its start, `src/worker.ts`): bare Node processes with the
 * worker's V8 flags, 5 that make one and 5 that don't, each read settled; nothing of Photon loads before a first image.
 */
async function processorAlone(): Promise<void> {
	const cwd = release === undefined ? fileURLToPath(new URL("..", import.meta.url)) : join(release, "install");
	const flags = release === undefined ? ["--conditions=source", ...WORKER_V8_FLAGS] : WORKER_V8_FLAGS;
	// Each process ends by itself after 90 s, whatever happens to the bench.
	const idle = "setTimeout(() => process.exit(0), 90_000);";
	const made = `const { createNodePhotonImages } = await import("@earendil-works/pi-durable/images/node"); globalThis.images = await createNodePhotonImages(); ${idle}`;
	for (const [name, code] of [
		["a bare Node process with the worker's flags, idle", idle],
		["the same, Durable's image processor made", made],
	] as const) {
		const children = Array.from({ length: 5 }, () =>
			spawn(process.execPath, [...flags, "--input-type=module", "-e", code], { cwd, stdio: "ignore" }),
		);
		try {
			row(name, await Promise.all(children.map(({ pid }) => settled(pid!))));
		} finally {
			for (const child of children) child.kill();
		}
	}
}

/** What V8 holds against the rest of each worker's USS (`readings`, KiB, read `when`): medians, MiB. */
async function heapAndNative(fleet: Fleet, when: string, readings: readonly number[]): Promise<void> {
	const answer = await askServer(fleet.dataDir, { kind: "command", name: "hbench.heap" }, 60_000);
	if (answer.kind !== "answered" || answer.answer.kind !== "answer")
		throw new Error(`bench: ${JSON.stringify(answer)}`);
	// The bench plugin's answer: one entry per worker (`HeapUse` with its pid).
	const heaps = answer.answer.value as {
		pid: number;
		used: number;
		physical: number;
		malloced: number;
		external: number;
	}[];
	const mappings = await Promise.all(fleet.pids.map(ussByMapping));
	const kib = (bytes: number) => bytes / 1024;
	const of = (values: readonly number[]) => mib(median(values));
	line(`${when}: USS`, of(readings));
	line(
		`${when}: V8 heap, resident / live`,
		`${of(heaps.map((h) => kib(h.physical)))} / ${of(heaps.map((h) => kib(h.used)))}`,
	);
	line(
		`${when}: V8's own malloc, external`,
		`${of(heaps.map((h) => kib(h.malloced)))}, ${of(heaps.map((h) => kib(h.external)))}`,
	);
	line(
		`${when}: USS by mapping: glibc arena / anonymous / files`,
		`${of(mappings.map((m) => m.arena))} / ${of(mappings.map((m) => m.anonymous))} / ${of(mappings.map((m) => m.files))}`,
	);
	line(
		`${when}: native (USS less V8's resident heap)`,
		of(fleet.pids.map((pid, i) => readings[i]! - kib(heaps.find((h) => h.pid === pid)?.physical ?? 0))),
	);
}

/** Seconds since `since`, one decimal. */
function seconds(since: number): string {
	return `${((Date.now() - since) / 1000).toFixed(1)} s`;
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
 * One launched server with `WORKERS` session workers, each worker's USS sampled every 250 ms from when all started until
 * its run ends.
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
	 * Every worker's USS (KiB) once all settled since `since` (`isSettled`), or the last samples at `by`, whichever comes
	 * first.
	 */
	async settled(since = Date.now(), by = Number.POSITIVE_INFINITY): Promise<number[]> {
		for (;;) {
			await sleep(SAMPLE_MS);
			const now = Date.now();
			if (now >= by || this.pids.every((pid) => isSettled(this.#samples.get(pid)!, since, now)))
				return this.pids.map((pid) => this.#samples.get(pid)!.at(-1)!.kib);
		}
	}

	/** Each worker's highest sample (KiB) from `from` until `to` (on, without it). */
	peaks(from: number, to = Number.POSITIVE_INFINITY): number[] {
		return this.pids.map((pid) =>
			this.#samples.get(pid)!.reduce((peak, { t, kib }) => (t >= from && t < to ? Math.max(peak, kib) : peak), 0),
		);
	}

	/** Samples every worker each `SAMPLE_MS` while the run lasts. */
	async #sample(): Promise<void> {
		while (this.#sampling) {
			for (const pid of this.pids) this.#samples.get(pid)!.push({ t: Date.now(), kib: await uss(pid) });
			await sleep(SAMPLE_MS);
		}
	}
}

/**
 * Writes the bench plugin's request code (`plugins/hbench/worker.ts`): pi-ai's Anthropic provider of this checkout,
 * bundled with its SDK into one CommonJS file of the plugin, outside its script, which the worker loads with Node on the
 * first request (or at start for the eager row).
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
