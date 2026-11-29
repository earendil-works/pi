// Benchmark of the plugins component (slice 7c §7, slice 12): a cold build of a 20-plugin set (one worker facet each,
// its own files, a copied contract, the app's API and kinds checked), a rebuild of one facet after an edit, the
// evaluation of a facet (`vm.Script`), and the heap after 100 reloads of one plugin on a host (old facets collected,
// V8's compilation cache off). Medians over runs. Then shared entries (ERNDL-1292): a build with an npm dependency's bare
// import, a build importing another plugin's kind, and an apply after an edit of a kind two plugins import (until both
// are rebuilt); the kind imported by package name from another root (`KIND_IMPORT=package`, the default) or by
// relative path within one root (`KIND_IMPORT=relative`, the only way before shared entries); the first run apart.
// Run by hand from packages/chord (not in CI), through the rework's heavy.sh for comparisons:
//   heavy.sh bench -- node --conditions=source --experimental-strip-types --expose-gc test/bench/plugins.ts
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { createHost } from "../../src/host/index.ts";
import * as chord from "../../src/index.ts";
import {
	type BuiltScript,
	buildFacet,
	createPlugins,
	discoverPlugins,
	evaluateFacet,
} from "../../src/node/plugins/index.ts";

const PLUGINS = 20;
const RUNS = 7;
const RELOADS = 100;

const gc = (globalThis as { gc?: () => void }).gc!;
// The app's API (its v1 is Chord's surface here): every import is checked by version and kind, as in an app.
const HOST_PACKAGES = { "@bench/app/v1": chord };
const API = { name: "@bench/app", versions: ["v1"] } as const;
const KINDS = ["server", "worker"];
const NODE = { platform: "node", hostPackages: Object.keys(HOST_PACKAGES), api: API, kinds: KINDS } as const;

/** A plugin's worker facet: a store over a document, a derive, a method, a helper module and the shared contract. */
function worker(index: number, label: string): string {
	return [
		'import { constant, defineFacet, defineState, int, local, method, obj, str } from "@bench/app/v1";',
		'import { Shared } from "../contracts/contract.ts";',
		'import { format } from "./format.ts";',
		`const Store = local("bench.store${index}", { version: 1, params: {}, members: { label: str(), n: int(), bump: method(undefined, int()) } });`,
		'const Count = defineState("count", { schema: obj({ n: int() }), version: 1, initial: () => ({ n: 0 }) });',
		"export default defineFacet((host) => host.serve(Store, (_, self) => {",
		"  const doc = self.state(Count);",
		`  return { label: constant(format(${JSON.stringify(label)}, Shared.name)), n: self.derive([doc], ([d]) => d.n),`,
		"    bump: async (ctx) => { await doc.change((d) => { d.n += 1; }, ctx); return doc.value.n; } };",
		"}));",
	].join("\n");
}

/** Writes the 20-plugin set (and the contracts plugin) under a new root. */
async function pluginSet(): Promise<string> {
	const root = await mkdtemp(join(tmpdir(), "chord-bench-plugins-"));
	const write = async (dir: string, files: Record<string, string>) => {
		await mkdir(join(root, dir), { recursive: true });
		for (const [file, text] of Object.entries(files)) await writeFile(join(root, dir, file), text);
	};
	await write("contracts", {
		"package.json": JSON.stringify({ name: "@bench/contracts", type: "module" }),
		"contract.ts":
			'import { local, str } from "@bench/app/v1";\nexport const Shared = local("bench.shared", { version: 1, params: {}, members: { name: str() } });',
	});
	for (let index = 0; index < PLUGINS; index++) {
		await write(`p${index}`, {
			"package.json": JSON.stringify({ name: `@bench/p${index}`, type: "module" }),
			"worker.ts": worker(index, "v1"),
			"format.ts":
				'export function format(label: string, name: string): string {\n  return label + " (" + name + ")";\n}',
		});
	}
	return root;
}

/** Median of `values`. */
function median(values: number[]): number {
	return values.sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
}

const root = await pluginSet();
const { plugins } = await discoverPlugins([root], { kinds: KINDS }, context);
const options = { ...NODE, plugins } as const;
const facets = plugins.filter((plugin) => plugin.facets.worker !== undefined);

// A cold build of every worker facet (each its own esbuild build, all at once as the component runs them).
const cold: number[] = [];
let scripts: BuiltScript[] = [];
for (let run = 0; run < RUNS; run++) {
	const started = performance.now();
	const built = await Promise.all(facets.map((plugin) => buildFacet(plugin, "worker", options, context)));
	cold.push(performance.now() - started);
	scripts = built.filter((each): each is BuiltScript => each.kind === "script");
}
const bytes = scripts.reduce((sum, each) => sum + each.source.length, 0);
console.log(
	`cold build of ${facets.length} worker facets: ${median(cold).toFixed(1)} ms (median of ${RUNS}), ${(bytes / 1024).toFixed(1)} KiB of scripts`,
);

// A rebuild of one facet after an edit.
const rebuild: number[] = [];
for (let run = 0; run < RUNS; run++) {
	await writeFile(join(root, "p0", "worker.ts"), worker(0, `edit ${run}`));
	const started = performance.now();
	await buildFacet(facets[0]!, "worker", options, context);
	rebuild.push(performance.now() - started);
}
console.log(`rebuild of one facet: ${median(rebuild).toFixed(1)} ms (median of ${RUNS})`);

// The evaluation of a facet: compile and run its script.
const evaluations: number[] = [];
for (let run = 0; run < RUNS; run++) {
	const started = performance.now();
	for (let index = 0; index < scripts.length; index++) {
		evaluateFacet(scripts[index]!, { hostPackages: HOST_PACKAGES, plugin: facets[index]! });
	}
	evaluations.push((performance.now() - started) / scripts.length);
}
console.log(`evaluation per facet: ${median(evaluations).toFixed(2)} ms (median of ${RUNS})`);

// The heap after 100 reloads of one plugin on a host, against after a warm-up (two builds alternating).
const KIND = { platform: "node", hostPackages: Object.keys(HOST_PACKAGES) } as const;
const component = createPlugins(
	{ roots: [root], api: API, kinds: { server: KIND, worker: KIND }, onError: () => {} },
	context,
);
const host = createHost({ onError: () => {} });
await component.load(host, { kind: "worker", core: [], modules: HOST_PACKAGES }, context);
await writeFile(join(root, "p0", "worker.ts"), worker(0, "a"));
const first = await component.build(["@bench/p0"], context);
await writeFile(join(root, "p0", "worker.ts"), worker(0, "b"));
const second = await component.build(["@bench/p0"], context);
const settled = async (): Promise<number> => {
	for (let round = 0; round < 5; round++) {
		await new Promise((resolve) => setImmediate(resolve));
		gc();
	}
	return process.memoryUsage().heapUsed;
};
for (let reload = 0; reload < 10; reload++) await component.reload(host, reload % 2 === 0 ? second : first, context);
const warm = await settled();
const reloadTimes: number[] = [];
for (let reload = 0; reload < RELOADS; reload++) {
	const started = performance.now();
	await component.reload(host, reload % 2 === 0 ? second : first, context);
	reloadTimes.push(performance.now() - started);
}
const after = await settled();
console.log(
	`reload of one plugin (evaluation and host reload): ${median(reloadTimes).toFixed(2)} ms (median of ${RELOADS})`,
);
console.log(`heap after ${RELOADS} reloads: ${((after - warm) / 1024).toFixed(0)} KiB against after the warm-up`);
await host.close(context);
component.close();
await rm(root, { recursive: true, force: true });

// Shared entries (ERNDL-1292). Each case: the first (cold) run apart, then the median, min and max of the others.
const SHARED_RUNS = 21;
const byPackage = (process.env.KIND_IMPORT ?? "package") === "package";

/** `values` as `first; median (min-max)` in ms, the first run apart. */
function spread(values: readonly number[]): string {
	const [first, ...rest] = values;
	const sorted = [...rest].sort((a, b) => a - b);
	const at = (n: number) => n.toFixed(2);
	return `first ${at(first!)} ms; median ${at(sorted[Math.floor(sorted.length / 2)]!)} ms (${at(sorted[0]!)}-${at(sorted[sorted.length - 1]!)}) of ${rest.length}`;
}

/** The polls plugin's kind file, labelled `label`: a contract and the kind's data, a helper imported relatively. */
const pollsKind = (label: string) =>
	[
		'import { int, local } from "@bench/app/v1";',
		'import { title } from "./title.ts";',
		'export const Tally = local("bench.tally", { version: 1, params: {}, members: { votes: int() } });',
		`export const PollsKind = { name: "bench.poll", title, label: ${JSON.stringify(label)} };`,
	].join("\n");

/** An importer's worker facet: the polls kind's label in a store object of its own. */
const importer = (index: number, from: string) =>
	[
		'import { constant, defineFacet, local, str } from "@bench/app/v1";',
		`import { PollsKind } from ${JSON.stringify(from)};`,
		`const Shown = local("bench.shown${index}", { version: 1, params: {}, members: { label: str() } });`,
		"export default defineFacet((host) => host.serve(Shown, () => ({ label: constant(PollsKind.label) })));",
	].join("\n");

/** Writes `files` into `dir`. */
async function writeAll(dir: string, files: Record<string, string>): Promise<void> {
	await mkdir(dir, { recursive: true });
	for (const [file, text] of Object.entries(files)) {
		await mkdir(join(dir, file, ".."), { recursive: true });
		await writeFile(join(dir, file), text);
	}
}

// Root A holds polls; the two importers are in root B (by package name) or in root A (by relative path); `deps` (root
// A) imports an npm dependency by bare specifier, the same on both sides.
const appRoot = await mkdtemp(join(tmpdir(), "chord-bench-shared-a-"));
const userRoot = await mkdtemp(join(tmpdir(), "chord-bench-shared-b-"));
await writeAll(join(appRoot, "polls"), {
	"package.json": JSON.stringify({ name: "@bench/polls", type: "module" }),
	"kind.ts": pollsKind("v0"),
	"title.ts": 'export const title = "Polls";',
});
await writeAll(join(appRoot, "deps"), {
	"package.json": JSON.stringify({ name: "@bench/deps", type: "module", dependencies: { "pad-dep": "1.0.0" } }),
	"worker.ts": [
		'import { constant, defineFacet, local, str } from "@bench/app/v1";',
		'import { pad } from "pad-dep";',
		'const Padded = local("bench.padded", { version: 1, params: {}, members: { label: str() } });',
		'export default defineFacet((host) => host.serve(Padded, () => ({ label: constant(pad("x")) })));',
	].join("\n"),
	"node_modules/pad-dep/package.json": JSON.stringify({ name: "pad-dep", version: "1.0.0", main: "index.js" }),
	"node_modules/pad-dep/index.js": 'exports.pad = (s) => "pad:" + s;',
});
const importersRoot = byPackage ? userRoot : appRoot;
for (const index of [1, 2]) {
	await writeAll(join(importersRoot, `importer${index}`), {
		"package.json": JSON.stringify({ name: `@bench/importer${index}`, type: "module" }),
		"worker.ts": importer(index, byPackage ? "@bench/polls/kind" : "../polls/kind.ts"),
	});
}
const sharedRoots = [appRoot, userRoot];
const shared = { shared: ["kind"] };
const discovered = (await discoverPlugins(sharedRoots, { kinds: KINDS }, context)).plugins;
const named = (name: string) => discovered.find((plugin) => plugin.name === name)!;
const timed = async (fn: () => Promise<unknown>): Promise<number> => {
	const started = performance.now();
	await fn();
	return performance.now() - started;
};

// (a) A build of a facet importing an npm dependency by bare specifier (the resolver's path for every bare import).
/** Builds `name`'s worker facet with the shared entries; a failed build ends the bench (no sample of a failure). */
const buildShared = async (name: string): Promise<void> => {
	const built = await buildFacet(named(name), "worker", { ...NODE, plugins: discovered, ...shared }, context);
	if (built.kind === "failed") throw new Error(built.errors.join("\n"));
};
const npmBuilds: number[] = [];
for (let run = 0; run < SHARED_RUNS; run++) npmBuilds.push(await timed(() => buildShared("@bench/deps")));
console.log(`shared (a) build with an npm bare import: ${spread(npmBuilds)}`);

// (b) A build of a facet importing the polls kind (and, through it, its title file).
const kindBuilds: number[] = [];
for (let run = 0; run < SHARED_RUNS; run++) kindBuilds.push(await timed(() => buildShared("@bench/importer1")));
console.log(
	`shared (b) build importing a kind (${byPackage ? "package name, another root" : "relative path, one root"}): ${spread(kindBuilds)}`,
);

// (c) An edit of the kind, then an apply until both importers are rebuilt and reloaded on a host (the marks awaited
//     first: the watcher's latency is not the apply's).
const sharedComponent = createPlugins(
	{ roots: sharedRoots, api: API, kinds: { server: KIND, worker: KIND }, ...shared, onError: () => {} },
	context,
);
const sharedHost = createHost({ onError: () => {} });
await sharedComponent.load(sharedHost, { kind: "worker", core: [], modules: HOST_PACKAGES }, context);
const step = sharedComponent.step("worker", sharedHost);
const applies: number[] = [];
for (let run = 0; run < SHARED_RUNS; run++) {
	await writeFile(join(appRoot, "polls", "kind.ts"), pollsKind(`v${run + 1}`));
	while (!["@bench/importer1", "@bench/importer2"].every((name) => sharedComponent.state.value.dirty.includes(name))) {
		await new Promise((resolve) => setTimeout(resolve, 5));
	}
	applies.push(
		await timed(async () => {
			const rolled = await sharedComponent.apply([step], context);
			const host = rolled.steps[0]!.hosts[0]!;
			if (host.kind !== "reloaded" || host.report.plugins.changed.length !== 2) throw new Error("not both rebuilt");
		}),
	);
}
console.log(`shared (c) apply after a kind edit, two importers rebuilt: ${spread(applies)}`);
await sharedHost.close(context);
sharedComponent.close();
await rm(appRoot, { recursive: true, force: true });
await rm(userRoot, { recursive: true, force: true });
