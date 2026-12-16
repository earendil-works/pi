// Benchmark of what a followed source keeps of its runtime's values (ERNDL-1289, D27, D72): the heap per followed
// source after 1, 10 and 100 replacements of every source's value, over the heap once every source attached (each
// holding its first value then). 1,000 sources per case, each value 4 KiB of its own (an array of 512 numbers: a string
// V8 may build as a rope over a shared part), so a source that keeps its first value shows about +4 KiB, one that keeps
// only its current value about 0. Two cases:
// `follow` (`self.follow(attach)`, one runtime per object) and `over` (`self.follow(over, attach)` over a registry
// that gives the runtimes). A warm-up group of 200 sources runs the same replacements first (code, its feedback and
// caches the first sources make are no source's). Each case runs in a process of its own, with `--no-flush-bytecode`
// (V8's bytecode flushing frees megabytes mid-run and hides small growth: ERNDL-1289 decision 4) and no telemetry
// recorder (D24); the heap is read after repeated collections.
// Run by hand from packages/chord (not in CI), pinned to otherwise idle CPUs (`taskset`) for numbers that count:
//   node --conditions=source --experimental-strip-types test/bench/follow-heap.ts
import { spawnSync } from "node:child_process";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { local, str, unknown } from "../../src/contracts/index.ts";
import type { Op } from "../../src/delta/index.ts";
import { createHost, defineFacet, type FollowAttach, type FollowObserver } from "../../src/host/index.ts";
import { defineRegistry } from "../../src/registries/index.ts";

const SOURCES = 1_000;
const WARM_UP = 200;
const MARKS = [1, 10, 100] as const;
const VALUE_LENGTH = 512;
const CASES = ["follow", "over"] as const;

type Case = (typeof CASES)[number];

type Value = { readonly n: number; readonly data: number[] };

/** A runtime with synchronous observers, as Durable's views have them; each value replaces the last whole. */
class Runtime {
	readonly id: number;
	value: Value;
	readonly #observers = new Set<FollowObserver<Value>>();

	constructor(id: number) {
		this.id = id;
		this.value = nthValue(id, 0);
	}

	readonly attach: FollowAttach<Value> = async (observer) => {
		this.#observers.add(observer);
		return { value: this.value, detach: () => this.#observers.delete(observer) };
	};

	/** The `n`th value, given to every observer as a replacement. */
	replace(n: number): void {
		const value = nthValue(this.id, n);
		const ops: Op[] = [["r", value]];
		this.value = value;
		for (const observer of this.#observers) observer.advance({ kind: "value", value, ops, retired: false }, context);
	}
}

/** Value `n` of runtime `id`: 4 KiB of elements of its own. */
function nthValue(id: number, n: number): Value {
	return { n, data: Array.from({ length: VALUE_LENGTH }, () => id + n) };
}

/** The runtimes the registry gives, by object id (`over`). */
type Runtimes = { readonly runtime: (id: number) => Runtime };

const RuntimesRegistry = defineRegistry<Runtimes, Runtimes>("bench.runtimes", { version: 1 });

const Follower = local("bench.follower", { version: 1, params: { id: str() }, members: { a: unknown() } });

const Giver = local("bench.giver", { version: 1, params: {}, members: {} });

if (process.argv[2] === "case") await measure(process.argv[3] as Case);
else parent();

/** Runs each case in a child process of its own and prints its heap per source, KiB. */
function parent(): void {
	console.log(
		`${SOURCES} followed sources, values of ${VALUE_LENGTH} numbers; heap per source over the attached heap, KiB`,
	);
	console.log(`case\t${MARKS.map((mark) => `after ${mark}`).join("\t")}`);
	for (const name of CASES) {
		const child = spawnSync(
			process.execPath,
			["--expose-gc", "--no-flush-bytecode", ...process.execArgv, process.argv[1]!, "case", name],
			{ encoding: "utf8" },
		);
		if (child.status !== 0) throw new Error(`case ${name} failed: ${child.stderr}`);
		const perSource = JSON.parse(child.stdout) as number[];
		console.log(`${name}\t${perSource.map((kib) => kib.toFixed(3)).join("\t")}`);
	}
}

/** One case: the heap per source after each mark, printed as JSON. */
async function measure(name: Case): Promise<void> {
	const runtimes = Array.from({ length: WARM_UP + SOURCES }, (_, id) => new Runtime(id));
	const host = createHost({ onError: (error) => console.error(error) });
	await host.load([{ name: "@bench/follow", facet: facetOf(name, runtimes) }], context);
	const warm = runtimes.slice(0, WARM_UP);
	const measured = runtimes.slice(WARM_UP);
	const references = [];
	for (const runtime of warm) references.push(await host.get(Follower, { id: String(runtime.id) }, context));
	await replaceUpTo(warm, MARKS.at(-1)!);
	for (const runtime of measured) references.push(await host.get(Follower, { id: String(runtime.id) }, context));
	const attached = await settledHeap();
	const perSource: number[] = [];
	let done = 0;
	for (const mark of MARKS) {
		done = await replaceUpTo(measured, mark, done);
		perSource.push((await settledHeap()) - attached);
	}
	process.stdout.write(JSON.stringify(perSource.map((bytes) => bytes / SOURCES / 1024)));
	await host.close(context);
	// Kept until here: the sources stay held while the heap is read.
	references.length = 0;
}

/** The facet serving `Follower` over `runtimes`, as the case follows them. */
function facetOf(name: Case, runtimes: readonly Runtime[]) {
	return defineFacet((h) => {
		if (name === "follow") {
			h.serve(Follower, ({ id }, self) => ({ a: self.follow(runtimes[Number(id)]!.attach) }));
			return;
		}
		h.serve(RuntimesRegistry, { compose: (table) => table[0]!.value });
		h.serve(Giver, (_, self) => {
			self.contribute(RuntimesRegistry, { runtime: (id) => runtimes[id]! });
			return {};
		});
		h.serve(Follower, ({ id }, self) => {
			const given = self.registry(RuntimesRegistry);
			return { a: self.follow(given, (value, observer, ctx) => value.runtime(Number(id)).attach(observer, ctx)) };
		});
	});
}

/** Replaces every runtime's value until each had `mark` replacements (from `done`); returns `mark`. */
async function replaceUpTo(runtimes: readonly Runtime[], mark: number, done = 0): Promise<number> {
	for (let n = done + 1; n <= mark; n++) {
		for (const runtime of runtimes) runtime.replace(n);
		// The calls are applied in one batch on the next microtask; a turn later every frame went out.
		await new Promise((resolve) => setImmediate(resolve));
	}
	return mark;
}

/** The heap in use once pending work ran and garbage was collected, repeatedly. */
async function settledHeap(): Promise<number> {
	for (let round = 0; round < 6; round++) {
		await new Promise((resolve) => setImmediate(resolve));
		globalThis.gc!();
	}
	return process.memoryUsage().heapUsed;
}
