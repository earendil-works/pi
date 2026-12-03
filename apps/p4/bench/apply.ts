// The apply's numbers once it compares the bases (ERNDL-1295), on a copy of the app (`test/copied.ts`) launched as its
// owner starts it, p4 or p3 (`--app p3`, the A/B's other side, whose apply compares nothing):
// - the first apply after a start: it records the bases (the page's build, the server's and the workers' scans in the
//   base child; p3 builds the page); the first launch's apart (cold), then warm launches;
// - an apply after a base edit (the copy's `src/api/v1/worker.ts`, a workers' and the server's base file): checked, on
//   p4, that it answers exactly that file as restart needed and compared every base; 20 rounds;
// - an apply with nothing changed, the edit still named: 20 rounds;
// - `--soak` (p4 only): the server's heap after garbage collection (no-op telemetry, as the in-memory recorder would
//   grow the heap by design; bytecode never flushed, so no flush shrinks a reading) after 1 to 1,000 applies, each
//   after another base edit, read by the bench plugin's `bench.heap`, with the growth per apply since the reading
//   before, so what the records and the sweeps keep per apply shows, and a plateau tells apart from a leak.
// Every number is a metric of the result format (`support/result.ts`), named alike for p4 and p3 so `bench:compare
// --against p3` pairs them; quick runs (`P4_BENCH_QUICK=1`) take 10 launches and 10 applies of each kind. The soak's
// readings are metrics too (each reading, each growth per apply), for a person comparing soaks; `bench:compare` does
// not pass `--soak`. Every answer is checked: no step stopped, every host reloaded with no plugin failed. Run from
// apps/p4 with Node 26: node --conditions=source --disable-warning=ExperimentalWarning bench/apply.ts [--app p3]
// [--soak]. Every launched server is stopped however the bench ends (`support/launched.ts`).

import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import type { ApplyAnswer } from "@earendil-works/p4/v1/server";
import { askServer } from "../src/local-socket.ts";
import { copyApp } from "../test/copied.ts";
import { launchTracked, withServer } from "./support/launched.ts";
import { type P3Host, p3Reloaded } from "./support/p3-side.ts";
import { benchResults } from "./support/result.ts";

const { app, soak } = parseArgs({
	options: { app: { type: "string", default: "p4" }, soak: { type: "boolean", default: false } },
}).values;
if (app !== "p4" && app !== "p3") throw new Error(`bench: --app p4 or p3, not ${app}`);
if (soak && app !== "p4") throw new Error("bench: --soak is p4's alone");
console.log(`${app} from a copy of this checkout's source, Node ${process.versions.node}`);

const results = benchResults("apply");

/** How many warm launches, and how many applies of each kind. */
const RUNS = results.runs(20, 10);

/** The soak's readings: after this many applies. */
const SOAK = [1, 10, 50, 100, 200, 400, 600, 800, 1000];

/** The bench's heap plugin (p4's soak). */
const HEAP = fileURLToPath(new URL("./plugins/heap/", import.meta.url));

const copy = await copyApp(app);
const root = await mkdtemp(join(tmpdir(), `${app}-apply-bench-`));
// A checkout's command has no compile cache, whatever this shell set.
const env = { ...process.env, NODE_COMPILE_CACHE: undefined };
/** The base file the bench edits: read by the workers' base and the server's own code. */
const edited = join(copy.app, "src", "api", "v1", "worker.ts");
const original = await readFile(edited, "utf8");
let edits = 0;
try {
	const firsts: number[] = [];
	for (let i = 0; i <= RUNS; i++) {
		const server = await launchTracked(copy.command, join(root, `launch-${i % 2}`), env);
		await withServer(server, async () => {
			const { ms } = await applied(server.dataDir, []);
			firsts.push(ms);
		});
	}
	results.time("first apply after a start", firsts.slice(1), { cold: firsts[0]! });

	const dataDir = join(root, "pi");
	await mkdir(join(dataDir, "plugins"), { recursive: true, mode: 0o700 });
	if (soak) await cp(HEAP, join(dataDir, "plugins", "heap"), { recursive: true });
	const server = await launchTracked(copy.command, dataDir, env);
	await withServer(server, async () => {
		await applied(dataDir, []);
		const afterEdit: number[] = [];
		for (let i = 0; i < RUNS; i++) {
			await edit();
			afterEdit.push((await applied(dataDir, [edited])).ms);
		}
		results.time("apply after a base edit", afterEdit);
		const unchanged: number[] = [];
		for (let i = 0; i < RUNS; i++) unchanged.push((await applied(dataDir, [edited])).ms);
		results.time("apply, nothing changed since", unchanged);
		if (!soak) return;
		let done = 0;
		let previous: { readonly at: number; readonly bytes: number } | undefined;
		for (const at of SOAK) {
			for (; done < at; done++) {
				await edit();
				await applied(dataDir, [edited]);
			}
			const bytes = await heap(dataDir);
			results.memory(`server heap after GC, ${at} applies with base edits`, [bytes]);
			if (previous !== undefined) {
				const growth = (bytes - previous.bytes) / (at - previous.at);
				results.perOperation(`server heap growth per apply, ${previous.at} to ${at}`, [growth]);
			}
			previous = { at, bytes };
		}
	});
} finally {
	await writeFile(edited, original);
	await rm(root, { recursive: true, force: true });
	await copy.remove();
}
await results.write();

/** Edits the base file the bench edits: other bytes each time. */
async function edit(): Promise<void> {
	await writeFile(edited, `${original}\n// edit ${++edits}\n`);
}

/**
 * An apply over `dataDir`'s socket, as `p4 apply` asks it, and its time; throws unless no step stopped, every host
 * reloaded with no plugin failed, and (p4) it named exactly `restartNeeded` and compared every base.
 */
async function applied(dataDir: string, restartNeeded: readonly string[]): Promise<{ readonly ms: number }> {
	const started = performance.now();
	const reply = await askServer(dataDir, { kind: "command", name: "apply" }, 120_000);
	const ms = performance.now() - started;
	if (reply.kind !== "answered" || reply.answer.kind !== "answer") throw new Error(`bench: ${JSON.stringify(reply)}`);
	// The control plugin's answer to `apply`, JSON of the app the bench launched: p4's `ApplyAnswer`, or p3's, whose
	// hosts are untagged and which names no base file (`p3-side.ts`).
	const answer = reply.answer.value as ApplyAnswer;
	const hosts = answer.steps.flatMap((step) => step.hosts as readonly unknown[]);
	const fine =
		app === "p3"
			? (hosts as readonly P3Host[]).every(p3Reloaded)
			: (hosts as readonly ApplyAnswer["steps"][number]["hosts"][number][]).every(
					(host) => host.kind === "reloaded" && host.failed.length === 0,
				) &&
				answer.comparison.kind === "compared" &&
				answer.restartNeeded.length === restartNeeded.length &&
				answer.restartNeeded.every((file, i) => file === restartNeeded[i]);
	if (answer.stopped !== null || !fine) throw new Error(`bench: the apply's answer: ${JSON.stringify(answer)}`);
	return { ms };
}

/** The server's heap in use after garbage collection, in bytes (the bench plugin's `bench.heap`). */
async function heap(dataDir: string): Promise<number> {
	const reply = await askServer(dataDir, { kind: "command", name: "bench.heap" }, 30_000);
	if (reply.kind !== "answered" || reply.answer.kind !== "answer") throw new Error(`bench: ${JSON.stringify(reply)}`);
	return reply.answer.value as number;
}
