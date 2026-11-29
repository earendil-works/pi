// Benchmark of the workers component's rollout step (ERNDL-1296): 20 running workers with 20 worker plugins each; the
// time of a rollout of an unchanged set and of one with one changed plugin (medians, min and max over 20 runs each, in
// ms to the microsecond), and the server's heap per idle worker after 80 rollouts. Uses the public API only, so the same
// file runs on an older checkout for an A/B. Also prints the size of the control messages as the IPC channel's V8
// serialization sends them, at 1 and 20 plugins, built from the bench's own shipped scripts (their real names and
// digests): `ready` (every plugin added) and `reloaded` (one changed) without and with what the worker runs, and the
// `reload` request they answer.
// Run by hand from packages/chord (not in CI), pinned (the rework runs it through heavy.sh bench):
//   node --conditions=source --experimental-strip-types --expose-gc test/bench/workers-rollout.ts
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { serialize } from "node:v8";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { hostKind, remote, str } from "../../src/contracts/index.ts";
import { createHost } from "../../src/host/index.ts";
import * as chord from "../../src/index.ts";
import { createPlugins } from "../../src/node/plugins/index.ts";
import { createWorkers } from "../../src/node/workers/index.ts";

const WORKERS = 20;
const PLUGINS = 20;
const RUNS = 20;
const SETTLE_ROLLOUTS = 40;
const ENTRY = fileURLToPath(new URL("../node/fixtures/workers/worker.ts", import.meta.url));
const FIXTURES = fileURLToPath(new URL("../node/fixtures/workers/plugins/", import.meta.url));
const EXEC_ARGV = ["--conditions=source", "--experimental-strip-types", "--no-warnings"];

const gc = (globalThis as { gc?: () => void }).gc!;
const Session = hostKind("session", { id: str() });

/** Writes plugin `@bench/p<n>` (a worker facet serving a constant label) into `root`. */
async function writeBenchPlugin(root: string, n: number, label: string): Promise<void> {
	const dir = join(root, `p${n}`);
	await mkdir(dir, { recursive: true });
	await writeFile(
		join(dir, "package.json"),
		`${JSON.stringify({ name: `@bench/p${n}`, private: true, type: "module" })}\n`,
	);
	await writeFile(
		join(dir, "worker.ts"),
		[
			'import { constant, defineFacet, local, str } from "@earendil-works/chord";',
			`const Item = local("bench.p${n}", { version: 1, params: {}, members: { label: str() } });`,
			`export default defineFacet((host) => host.serve(Item, () => ({ label: constant(${JSON.stringify(label)}) })));`,
		].join("\n"),
	);
}

/** Median, min and max of `values`, in ms to the microsecond. */
function summary(values: readonly number[]): string {
	const sorted = [...values].sort((a, b) => a - b);
	const median = sorted[Math.floor(sorted.length / 2)]!;
	return `median ${median.toFixed(3)} ms (min ${sorted[0]!.toFixed(3)}, max ${sorted.at(-1)!.toFixed(3)})`;
}

const root = await mkdtemp(join(tmpdir(), "chord-bench-rollout-"));
await cp(FIXTURES, root, { recursive: true });
for (let n = 1; n < PLUGINS; n++) await writeBenchPlugin(root, n, "v0");
const modules = { "@earendil-works/chord": chord };
const plugins = createPlugins(
	{ roots: [root], kinds: { worker: { platform: "node", hostPackages: Object.keys(modules) } }, onError: () => {} },
	context,
);
const shipped = await plugins.scripts("worker", context);

const server = createHost({ address: hostKind("server")(), principal: { kind: "server" }, onError: () => {} });
const workers = createWorkers(
	server,
	Session,
	{
		kind: "worker",
		entry: ENTRY,
		execArgv: EXEC_ARGV,
		authorize: () => true,
		principal: () => ({ kind: "worker" }),
		start: () => ({}),
		lock: (address) => `bench-rollout:${process.pid}:${address.key}`,
		// The server host has no store.
		store: undefined,
		plugins,
		onOutput: () => {},
		onError: () => {},
	},
	context,
);
await server.load([], context);
gc();
const heapBefore = process.memoryUsage().heapUsed;
// Each worker started and ready: a reference held on each (the fixture worker serves `test.notes`'s plugin types).
const Notes = remote("test.notes", {
	version: 1,
	params: { id: str() },
	hostAddress: ({ id }) => Session({ id }),
	state: { label: str() },
});
const held = [];
for (let i = 0; i < WORKERS; i++) held.push(await server.get(Notes, { id: `W${i}` }, context));
await new Promise((resolve) => setTimeout(resolve, 500));

const step = workers.step("workers");
const rollout = async () => plugins.rollout([step], await plugins.build([], context), context);

// A rollout of the set every worker runs already.
const unchanged: number[] = [];
for (let run = 0; run < RUNS; run++) {
	const started = performance.now();
	await rollout();
	unchanged.push(performance.now() - started);
}

// A rollout with one changed plugin: every worker reloads it.
const changed: number[] = [];
for (let run = 0; run < RUNS; run++) {
	await writeBenchPlugin(root, 1, `v${run + 1}`);
	const built = await plugins.build(["@bench/p1"], context);
	const started = performance.now();
	await plugins.rollout([step], built, context);
	changed.push(performance.now() - started);
}

for (let run = 0; run < SETTLE_ROLLOUTS; run++) await rollout();
await new Promise((resolve) => setTimeout(resolve, 200));
gc();
gc();
const heapAfter = process.memoryUsage().heapUsed;

console.log(`rollout, unchanged set, ${WORKERS} workers x ${PLUGINS} plugins: ${summary(unchanged)}`);
console.log(`rollout, one changed plugin, ${WORKERS} workers x ${PLUGINS} plugins: ${summary(changed)}`);
console.log(
	`server heap per idle worker after ${RUNS * 2 + SETTLE_ROLLOUTS} rollouts: ${((heapAfter - heapBefore) / WORKERS / 1024).toFixed(1)} KiB`,
);

// The control messages' size, as the IPC channel's V8 serialization sends them, from the scripts the workers started
// with: `ready` lists every plugin added, `reloaded` one changed; `runs` is each plugin's name and digest.
const sized = (message: object) => serialize({ "chord.workers": message }).byteLength;
for (const count of [1, PLUGINS]) {
	const scripts = shipped.slice(0, count);
	const names = scripts.map(({ plugin }) => plugin.name);
	const runs = new Map(scripts.map(({ plugin, built }) => [plugin.name, built.kind === "script" ? built.digest : ""]));
	const reportOf = (added: string[], changed: string[]) => ({
		plugins: { added, changed, removed: [] },
		failed: [],
		objects: [],
	});
	const ready = { kind: "ready", idle: true, report: reportOf(names, []) };
	const reloaded = { kind: "reloaded", report: reportOf([], names.slice(0, 1)) };
	console.log(
		`control messages at ${count} plugin(s): ready ${sized(ready)} B, with runs ${sized({ ...ready, runs })} B; reloaded ${sized(reloaded)} B, with runs ${sized({ ...reloaded, runs })} B; the reload request ${sized({ kind: "reload", scripts })} B`,
	);
}

for (const ref of held) ref.release();
await workers.close(context);
await server.close(context);
plugins.close();
await rm(root, { recursive: true, force: true });
