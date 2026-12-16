// Benchmark of applies on a server with a page (decision "A base change answers restart needed": the files named,
// nothing is rebuilt; D172: an apply first reads every file the watcher tracks and lists every directory): an apply with
// nothing changed; an apply after an edit of one of 20 web plugins, from the request to the published set (a set's
// plugin files are encoded once and shared by the sets kept); an apply after an edit of a file the page's base read
// (this side answers the files, `restartNeeded`); the server's heap after a GC and `arrayBuffers` after 1, 10 and 50
// plugin edits; an apply with nothing changed while 1,000 and 3,000 base files are recorded (this side's sweep reads
// and hashes each, and `changedBase` alone sweeps them); an apply with nothing changed while a plugin's 10 MiB asset is
// tracked, and the longest event-loop turn during it (this side hashes in 64 KiB steps); the heap the watcher keeps per
// file a build used (10,000 files, and after the facet is forgotten); and the scan of a Node entry's static graph (`nodeBaseInputs` of example
// 53's start script, the app kit's record of the server's own code, once per start): its time and the server's
// resident memory after one scan and after five (this side scans in the base child, killable at the close; the other
// in the server's process). The page base is example 56's page entry (React, react-dom, Chord's page), kept by using
// its `start`.
// One side per process, printed as JSON. A/B: copy this file into the other checkout's `test/bench/` and run, from
// packages/chord, pinned to otherwise idle CPUs (`taskset`):
//   node --conditions=source --experimental-strip-types --expose-gc --no-flush-bytecode --no-warnings \
//     test/bench/surfaces.ts --compare <other checkout>/packages/chord [--rounds 4]
// which runs both sides alternately, `--rounds` processes each, and prints medians (the first of each process apart,
// as cold).
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { hostKind } from "../../src/contracts/index.ts";
import { createHost } from "../../src/host/index.ts";
import { contentHash } from "../../src/node/plugins/base-inputs.ts";
import { NO_DISCOVERY } from "../../src/node/plugins/discover.ts";
import { type BuiltFacet, createPlugins, type Plugin, type Plugins } from "../../src/node/plugins/index.ts";
import { PluginWatcher } from "../../src/node/plugins/watcher.ts";
import * as surfaces from "../../src/node/surfaces/index.ts";
import * as workers from "../../src/node/workers/index.ts";
import { Batch } from "../../src/state/internal.ts";
import * as clientSurfaces from "../../src/surfaces/index.ts";

/** What one side measured. */
type Side = {
	/** Whether this side answers restart needed (`changedBase`) and takes a context in its surfaces. */
	readonly restartNeeded: boolean;
	readonly noop: readonly number[];
	readonly pluginEdit: { readonly cold: number; readonly warm: readonly number[] };
	readonly baseEdit: { readonly cold: number; readonly warm: readonly number[] };
	readonly memory: readonly { readonly after: number; readonly heap: number; readonly arrayBuffers: number }[];
	/** Per count of recorded base files: no-op applies, and (this side) `changedBase` calls. */
	readonly sweeps: readonly {
		readonly files: number;
		readonly apply: readonly number[];
		readonly changedBase: readonly number[];
	}[];
	/** The heap after a GC the watcher keeps per file of a facet's build of `HELD` files, and once it is forgotten. */
	readonly held: { readonly perFile: number; readonly afterForget: number };
	/** No-op applies with a plugin whose build read a large asset: their times and the longest event-loop turn in each. */
	readonly asset: { readonly apply: readonly number[]; readonly turn: readonly number[] };
	readonly scan: {
		readonly cold: number;
		readonly warm: readonly number[];
		readonly files: number;
		readonly rssFirst: number;
		readonly rss: number;
		readonly heap: number;
	};
};

const PLUGINS = 20;
const PLUGIN_EDITS = 50;
const SAMPLES = new Set([1, 10, 50]);
const BASE_EDITS = 20;
const NOOPS = 50;
const SCANS = 5;
const SWEPT = [1_000, 3_000];
const SWEEPS = 20;
const ASSET_BYTES = 10 * 2 ** 20;
const HELD = 10_000;
const PAGE = fileURLToPath(new URL("../examples/56-web/web/main.ts", import.meta.url));
const START = fileURLToPath(new URL("../examples/53-app/start.ts", import.meta.url));
const args = process.argv.slice(2);
const compare = args.includes("--compare") ? args[args.indexOf("--compare") + 1] : undefined;

if (compare === undefined) console.log(JSON.stringify(await measure()));
else compareSides(compare, Number(args.includes("--rounds") ? args[args.indexOf("--rounds") + 1] : 3));

/** Measures this checkout's side. */
async function measure(): Promise<Side> {
	// First, before anything else grew the process: the scan's effect on the server's memory.
	const scan = await scans();
	const gc = (globalThis as { gc?: () => void }).gc!;
	const dir = await realpath(await mkdtemp(join(tmpdir(), "chord-bench-surfaces-")));
	const root = join(dir, "plugins");
	for (let index = 0; index < PLUGINS; index++) await writeWebPlugin(root, index, 0);
	const entry = join(dir, "main.ts");
	const shared = join(dir, "shared.ts");
	await writeFile(shared, "export const generation = 0;\n");
	// The page's `start` used: Chord's package has no side effects, so a bare import of the page would be dropped.
	await writeFile(
		entry,
		`import { start } from ${JSON.stringify(PAGE)};\nimport { generation } from "./shared.ts";\nglobalThis.start = start;\nglobalThis.generation = generation;\n`,
	);
	type Principal = { readonly kind: "server" };
	const server = createHost<Principal>({
		address: hostKind("server")(),
		principal: { kind: "server" },
		onError: () => {},
	});
	const plugins = createPlugins(
		{ roots: [root], kinds: { web: { platform: "browser", hostPackages: [] } }, onError: () => {} },
		context,
	);
	// Feature detection across the two checkouts: this one's surface takes a context and no host.
	const restartNeeded = "ScriptsState" in clientSurfaces;
	const options = { plugins, entry, conditions: ["source"], routes: false } as const;
	const make = surfaces.webSurface as unknown as (
		...given: unknown[]
	) => surfaces.WebSurface<Principal> & { close?(): void };
	const web = restartNeeded ? make(options, context) : make(server, options);
	await server.load([{ name: "chord.web", facet: web.facet }], context);
	const built = await web.build();
	if (built.kind === "failed") throw built.error;
	await plugins.watchBase(built.inputs);
	const apply = async (): Promise<number> => {
		const at = performance.now();
		// This side's apply sweeps first and answers the restart-needed files, as the kit's `applyChanges` gives them.
		const result = (await plugins.apply([web.step("web")], context)) as {
			restartNeeded?: readonly string[];
		} & Awaited<ReturnType<Plugins["rollout"]>>;
		const elapsed = performance.now() - at;
		if (result.stopped !== undefined || result.steps[0]?.hosts[0]?.kind !== "reloaded")
			throw new Error(`the apply did not publish: ${JSON.stringify(result.steps)}`);
		if (restartNeeded && result.restartNeeded?.length !== (baseChanged(plugins) ? 1 : 0))
			throw new Error(`restart needed names ${JSON.stringify(result.restartNeeded)}`);
		return elapsed;
	};

	const noop: number[] = [];
	for (let index = 0; index < NOOPS; index++) noop.push(await apply());

	const edits: number[] = [];
	const memory: Side["memory"][number][] = [];
	for (let index = 1; index <= PLUGIN_EDITS; index++) {
		await writeWebPlugin(root, index % PLUGINS, index);
		await until(() => (plugins.state.value.dirty as readonly string[]).length > 0);
		edits.push(await apply());
		if (SAMPLES.has(index)) {
			for (let round = 0; round < 5; round++) {
				await new Promise((resolve) => setImmediate(resolve));
				gc();
			}
			const { heapUsed, arrayBuffers } = process.memoryUsage();
			memory.push({ after: index, heap: heapUsed, arrayBuffers });
		}
	}

	const baseEdits: number[] = [];
	for (let index = 1; index <= BASE_EDITS; index++) {
		await writeFile(shared, `export const generation = ${index};\n`);
		await until(() => baseChanged(plugins));
		baseEdits.push(await apply());
		await writeFile(shared, "export const generation = 0;\n");
		await until(() => !baseChanged(plugins));
	}

	web.close?.();
	await server.close(context);
	plugins.close();
	await rm(dir, { recursive: true, force: true });
	const sweeps = [];
	for (const files of SWEPT) sweeps.push(await sweep(files, restartNeeded));
	const held = await hold();
	const asset = await largeAsset();
	return {
		restartNeeded,
		noop,
		pluginEdit: { cold: edits[0]!, warm: edits.slice(1) },
		baseEdit: { cold: baseEdits[0]!, warm: baseEdits.slice(1) },
		memory,
		sweeps,
		held,
		asset,
		scan,
	};
}

/**
 * The heap (after a GC) a watcher keeps for a facet built from `HELD` files (its record of what the build used, and on
 * this side each file's reader and hash), per file, and once a discovery without the plugin forgot the facet. The
 * build's inputs stay alive throughout, as the plugins component keeps its latest build: their paths and hashes are
 * the build's, not the watcher's.
 */
async function hold(): Promise<Side["held"]> {
	const watcher = new PluginWatcher(
		{ roots: [], base: [], kinds: ["web"], failed: () => {}, compareFailed: () => {} },
		new Batch(() => {}, undefined),
	);
	const settled = async () => {
		for (let round = 0; round < 5; round++) {
			await new Promise((resolve) => setImmediate(resolve));
			(globalThis as { gc?: () => void }).gc!();
		}
		return process.memoryUsage().heapUsed;
	};
	// Flat strings, as a build's inputs arrive (esbuild's metafile is JSON): a template literal's result is a string made
	// of parts, flattened (and grown) by the first search in it, which would be counted as the watcher's.
	const inputs: { file: string; hash: string }[] = JSON.parse(
		JSON.stringify(
			Array.from({ length: HELD }, (_, index) => ({
				file: `/home/user/app/plugins/p/src/module-${index}.ts`,
				hash: contentHash(new TextEncoder().encode(String(index))),
			})),
		),
	);
	const built: BuiltFacet = {
		kind: "script",
		plugin: "@bench/p",
		facet: "web",
		source: "",
		digest: "",
		inputs,
		copied: [],
		tops: [],
		links: [],
		assets: [],
	};
	const plugin: Plugin = {
		name: "@bench/p",
		dir: "/home/user/app/plugins/p",
		root: "/home/user/app/plugins",
		repo: "/home/user/app/plugins/p",
		required: false,
		layout: "directory",
		facets: { web: "/home/user/app/plugins/p/web.ts" },
		package: undefined,
	};
	const before = await settled();
	const discovery = { ...NO_DISCOVERY, plugins: [plugin] };
	watcher.know(discovery, watcher.discoverySnapshot());
	await watcher.built(plugin, built, await watcher.building(plugin, context), context);
	watcher.firstSet("web", [{ plugin, built }]);
	const kept = await settled();
	watcher.know({ ...discovery, plugins: [] }, watcher.discoverySnapshot());
	// Its removal shipped: its record goes.
	watcher.retired([`${plugin.name}\u0000web`]);
	const forgotten = await settled();
	watcher.close();
	// Alive until here.
	if (inputs.length !== HELD) throw new Error("the build's inputs changed");
	return { perFile: (kept - before) / HELD, afterForget: (forgotten - before) / HELD };
}

/**
 * No-op applies with `count` base files recorded (in 20 directories), and, on this side, `changedBase` calls: the cost
 * of reading and hashing each at every apply.
 */
async function sweep(count: number, restartNeeded: boolean): Promise<Side["sweeps"][number]> {
	const dir = await realpath(await mkdtemp(join(tmpdir(), "chord-bench-sweep-")));
	const inputs = new Map<string, string>();
	for (let index = 0; index < count; index++) {
		const sub = join(dir, `d${index % 20}`);
		await mkdir(sub, { recursive: true });
		const file = join(sub, `f${index}.ts`);
		const text = `export const v${index} = ${index};\n`;
		await writeFile(file, text);
		inputs.set(file, contentHash(new TextEncoder().encode(text)));
	}
	await mkdir(join(dir, "plugins"));
	const plugins = createPlugins(
		{ roots: [join(dir, "plugins")], kinds: { web: { platform: "browser", hostPackages: [] } }, onError: () => {} },
		context,
	);
	await plugins.watchBase(inputs);
	const apply: number[] = [];
	const changedBase: number[] = [];
	for (let index = 0; index < SWEEPS; index++) {
		let at = performance.now();
		await plugins.apply([], context);
		apply.push(performance.now() - at);
		if (!restartNeeded) continue;
		at = performance.now();
		await plugins.changedBase(context);
		changedBase.push(performance.now() - at);
	}
	plugins.close();
	await rm(dir, { recursive: true, force: true });
	return { files: count, apply, changedBase };
}

/**
 * No-op applies (`SWEEPS`) on a component with one web plugin whose build read an asset of `ASSET_BYTES` (a WebAssembly
 * file, kept as a file): what a large tracked file costs an apply (this side reads and hashes it), and the longest
 * event-loop turn during each (a setImmediate chain's longest gap: this side hashes in steps, never the whole file in
 * one turn).
 */
async function largeAsset(): Promise<Side["asset"]> {
	const dir = await realpath(await mkdtemp(join(tmpdir(), "chord-bench-asset-")));
	const plugin = join(dir, "plugins", "p");
	await mkdir(plugin, { recursive: true });
	await writeFile(join(plugin, "package.json"), JSON.stringify({ name: "@bench/p", type: "module" }));
	await writeFile(join(plugin, "big.wasm"), randomBytes(ASSET_BYTES));
	await writeFile(
		join(plugin, "web.ts"),
		'import big from "./big.wasm";\nexport default { setup() { globalThis.big = big; } };\n',
	);
	const plugins = createPlugins(
		{ roots: [join(dir, "plugins")], kinds: { web: { platform: "browser", hostPackages: [] } }, onError: () => {} },
		context,
	);
	const built = (await plugins.scripts("web", context))[0]!.built;
	if (built.kind !== "script") throw new Error(`the asset plugin did not build: ${built.errors.join("; ")}`);
	const apply: number[] = [];
	const turn: number[] = [];
	for (let index = 0; index < SWEEPS; index++) {
		let last = performance.now();
		let longest = 0;
		let running = true;
		const tick = () => {
			const now = performance.now();
			longest = Math.max(longest, now - last);
			last = now;
			if (running) setImmediate(tick);
		};
		setImmediate(tick);
		const at = performance.now();
		await plugins.apply([], context);
		apply.push(performance.now() - at);
		running = false;
		turn.push(longest);
	}
	plugins.close();
	await rm(dir, { recursive: true, force: true });
	return { apply, turn };
}

/**
 * `SCANS` scans of example 53's start script (`nodeBaseInputs`): their times, the files found, and how much the
 * server's resident memory and heap (after a GC) grew.
 */
async function scans(): Promise<Side["scan"]> {
	const gc = (globalThis as { gc?: () => void }).gc!;
	gc();
	const before = process.memoryUsage();
	const times: number[] = [];
	let files = 0;
	let rssFirst = 0;
	// Exported from `chord/surfaces` on this side, from `chord/workers` on the other (which takes no context: an extra
	// argument it ignores).
	const scan = ("nodeBaseInputs" in surfaces ? surfaces : workers) as unknown as {
		nodeBaseInputs(
			entry: string,
			conditions: readonly string[],
			context: unknown,
		): Promise<ReadonlyMap<string, string>>;
	};
	for (let index = 0; index < SCANS; index++) {
		const at = performance.now();
		const inputs = await scan.nodeBaseInputs(START, ["source"], context);
		times.push(performance.now() - at);
		files = inputs.size;
		if (index === 0) {
			for (let round = 0; round < 5; round++) {
				await new Promise((resolve) => setImmediate(resolve));
				gc();
			}
			rssFirst = process.memoryUsage().rss - before.rss;
		}
	}
	for (let round = 0; round < 5; round++) {
		await new Promise((resolve) => setImmediate(resolve));
		gc();
	}
	const after = process.memoryUsage();
	return {
		cold: times[0]!,
		warm: times.slice(1),
		files,
		rssFirst,
		rss: after.rss - before.rss,
		heap: after.heapUsed - before.heapUsed,
	};
}

/** Writes web plugin number `index` into `root`, its code naming `version` (about 4 KB of script). */
async function writeWebPlugin(root: string, index: number, version: number): Promise<void> {
	const dir = join(root, `p${index}`);
	await mkdir(dir, { recursive: true });
	await writeFile(join(dir, "package.json"), JSON.stringify({ name: `@bench/p${index}`, type: "module" }));
	const text = JSON.stringify(`plugin ${index} version ${version} `.repeat(150));
	await writeFile(join(dir, "web.ts"), `export default { setup() { globalThis.text${index} = ${text}; } };\n`);
}

/**
 * Whether the marks name a changed base file. The file runs on both sides of an A/B, so it reads either shape: a list
 * of the files (ERNDL-1315) or the flag before it.
 */
function baseChanged(plugins: Plugins): boolean {
	const base: readonly string[] | boolean = plugins.state.value.base;
	return typeof base === "boolean" ? base : base.length > 0;
}

/** Waits until `done` holds (every 5 ms, at most 5 s). */
async function until(done: () => boolean): Promise<void> {
	for (let waited = 0; !done(); waited += 5) {
		if (waited > 5000) throw new Error("the watcher saw no change");
		await new Promise((resolve) => setTimeout(resolve, 5));
	}
}

/** Runs this checkout (A) and `other` (B) alternately, `rounds` processes each, and prints medians. */
function compareSides(other: string, rounds: number): void {
	const here = fileURLToPath(new URL("../..", import.meta.url));
	const runs: Record<"A" | "B", Side[]> = { A: [], B: [] };
	for (let round = 0; round < rounds; round++) {
		const order: ("A" | "B")[] = round % 2 === 0 ? ["A", "B"] : ["B", "A"];
		for (const side of order) {
			const cwd = side === "A" ? here : other;
			const run = spawnSync(
				process.execPath,
				[
					"--conditions=source",
					"--experimental-strip-types",
					"--expose-gc",
					"--no-flush-bytecode",
					"--no-warnings",
					"test/bench/surfaces.ts",
				],
				{ cwd, encoding: "utf8", timeout: 600_000 },
			);
			if (run.status !== 0) throw new Error(`side ${side} failed: ${run.stderr}`);
			runs[side].push(JSON.parse(run.stdout.trim().split("\n").at(-1)!) as Side);
		}
	}
	const row = (label: string, of: (side: Side) => number, unit: (value: number) => string) => {
		const cells = (["A", "B"] as const).map((side) => {
			const values = runs[side].map(of).sort((a, b) => a - b);
			return `${unit(median(values))} (${unit(values[0]!)}-${unit(values.at(-1)!)})`;
		});
		console.log(`| ${label} | ${cells.join(" | ")} |`);
	};
	const ms = (value: number) => `${value.toFixed(3)} ms`;
	const mib = (value: number) => `${(value / 2 ** 20).toFixed(2)} MiB`;
	const count = (value: number) => `${value}`;
	const bytes = (value: number) => `${value.toFixed(0)} B`;
	const warm = (values: readonly number[]) => median([...values].sort((a, b) => a - b));
	console.log(`| Measurement (${rounds} processes each) | A (${here}) | B (${other}) |`);
	console.log("| --- | --- | --- |");
	row("apply, nothing changed, median", (side) => warm(side.noop), ms);
	row("apply after a web plugin's edit, cold (the first)", (side) => side.pluginEdit.cold, ms);
	row("apply after a web plugin's edit, warm median", (side) => warm(side.pluginEdit.warm), ms);
	row("apply after a page-base edit, cold (the first)", (side) => side.baseEdit.cold, ms);
	row("apply after a page-base edit, warm median", (side) => warm(side.baseEdit.warm), ms);
	for (const after of SAMPLES) {
		const at = (side: Side) => side.memory.find((sample) => sample.after === after)!;
		row(`heap after a GC, after ${after} plugin edits`, (side) => at(side).heap, mib);
		row(`arrayBuffers, after ${after} plugin edits`, (side) => at(side).arrayBuffers, mib);
	}
	row("scan of example 53's start script, cold (the first)", (side) => side.scan.cold, ms);
	row("scan, warm median", (side) => warm(side.scan.warm), ms);
	for (const [index, files] of SWEPT.entries()) {
		row(`apply, nothing changed, ${files} base files recorded`, (side) => warm(side.sweeps[index]!.apply), ms);
		row(`changedBase alone, ${files} base files (A only)`, (side) => warm(side.sweeps[index]!.changedBase), ms);
	}
	row(
		`apply, nothing changed, a plugin's ${ASSET_BYTES / 2 ** 20} MiB asset tracked`,
		(side) => warm(side.asset.apply),
		ms,
	);
	row("longest event-loop turn during that apply, median", (side) => warm(side.asset.turn), ms);
	row(`heap kept per file of a facet's build (${HELD} files)`, (side) => side.held.perFile, bytes);
	row("heap kept per file once the facet is forgotten", (side) => side.held.afterForget, bytes);
	row("files the scan records", (side) => side.scan.files, count);
	row("server RSS growth after 1 scan (the kit's one per start)", (side) => side.scan.rssFirst, mib);
	row(`server RSS growth after ${SCANS} scans`, (side) => side.scan.rss, mib);
	row(`server heap growth after ${SCANS} scans (after a GC)`, (side) => side.scan.heap, mib);
}

/** The median of sorted `values` (the mean of the centre pair for an even count). */
function median(values: readonly number[]): number {
	const middle = values.length >> 1;
	return values.length % 2 === 1 ? values[middle]! : (values[middle - 1]! + values[middle]!) / 2;
}
