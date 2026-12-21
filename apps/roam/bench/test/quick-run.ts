// A bench of this checkout run once, quick, as `bench:compare` runs it (a process of its own, `PI_ROAM_BENCH_QUICK=1`,
// its JSON to a temporary file): the tests of each bench check what its conversion to the result format declares.

import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { BenchResult, Threshold } from "../support/result.ts";

const run = promisify(execFile);

/** This checkout's `apps/roam`. */
const APP = fileURLToPath(new URL("../../", import.meta.url));

/** What `bench/<name>.ts` with `args` wrote, run quick (bounded to 10 minutes). */
export async function quickRun(name: string, args: readonly string[] = []): Promise<BenchResult> {
	const dir = await mkdtemp(join(tmpdir(), "pi-roam-bench-quick-"));
	try {
		const json = join(dir, "result.json");
		const flags = ["--conditions=source", "--disable-warning=ExperimentalWarning"];
		await run(process.execPath, [...flags, join(APP, "bench", `${name}.ts`), ...args], {
			cwd: APP,
			env: { ...process.env, PI_ROAM_BENCH_JSON: json, PI_ROAM_BENCH_QUICK: "1" },
			timeout: 600_000,
		});
		// The file the bench just wrote through `result.ts`.
		return JSON.parse(await readFile(json, "utf8")) as BenchResult;
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

/** The metrics of `result` as `[name, unit, threshold, budget, has a cold run, n]`. */
export function declared(result: BenchResult): [string, string, Threshold, number | undefined, boolean, number][] {
	return result.metrics.map((metric) => [
		metric.name,
		metric.unit,
		metric.threshold,
		metric.budget,
		metric.cold !== undefined,
		metric.n,
	]);
}
