// Writes `test/timings.github.json`, each test file's seconds on GitHub's runners, which spread the shards evenly
// (`.github/workflows/pi-roam-tests.yml`, testing.md "On GitHub"): from the logs a run of the workflow uploaded.
//
//   gh run download <run id> -R earendil-works/pi -p 'logs-*' -D <folder>
//   node --conditions=source scripts/github-timings.ts <folder>
//
// Refresh it when the shards drift apart: an old file costs balance, never a test. A file it doesn't name counts by an
// estimate from its source (`test-plan.ts`), and one that is gone is dropped.

import { existsSync, globSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { componentSeconds, type FileTiming } from "./test-plan.ts";

const ROAM = fileURLToPath(new URL("..", import.meta.url));

const folder = process.argv[2];
if (folder === undefined) {
	console.error("github-timings: name the folder of a run's downloaded logs");
	process.exit(2);
}

const seconds = new Map<string, number>();
for (const log of globSync("**/*.log", { cwd: folder })) {
	// A job's log is named after its file, `/` as `__`; a file's slow cases and its parts have logs of their own.
	const file = basename(log, ".log")
		.replace(/(\.test\.ts)(\.\d+-of-\d+)?(\.slow)?$/, "$1")
		.replaceAll("__", "/");
	if (/^components-\d+$/.test(file)) {
		for (const [each, its] of componentSeconds(readFileSync(join(folder, log), "utf8")))
			if (existsSync(join(ROAM, each))) seconds.set(each, (seconds.get(each) ?? 0) + its);
		continue;
	}
	if (!file.endsWith(".test.ts") || !existsSync(join(ROAM, file))) continue;
	const ran = /^ℹ duration_ms ([\d.]+)$/m.exec(readFileSync(join(folder, log), "utf8"))?.[1];
	if (ran !== undefined) seconds.set(file, (seconds.get(file) ?? 0) + Number(ran) / 1000);
}
if (seconds.size === 0) {
	console.error(`github-timings: no test file's log in ${folder}`);
	process.exit(1);
}
const timings = [...seconds]
	.sort(([a], [b]) => (a < b ? -1 : 1))
	.map(([file, sum]): [string, FileTiming] => [file, { seconds: Math.round(sum * 10) / 10 }]);
writeFileSync(
	join(ROAM, "test", "timings.github.json"),
	`${JSON.stringify(Object.fromEntries(timings), null, "\t")}\n`,
);
console.log(
	`github-timings: ${timings.length} files, ${Math.round([...seconds.values()].reduce((a, b) => a + b, 0))} s`,
);
