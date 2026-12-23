// The mutation checks' runners (testing.md rule 12; `test/mutate.ts`) name files that exist: a rule's file and the test
// files that must catch it, quoted as paths under `apps/roam`; and each rule's `find` is in its file exactly once and its
// tests are there, however the runner writes their paths (each runner run with `--check`). A runner naming a moved test file has a baseline that fails, and a rule whose code moved
// can't be undone; this catches both where the suite runs, not when a runner does.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";

/** This checkout's `apps/roam`. */
const APP = fileURLToPath(new URL("..", import.meta.url));

/** The mutation runners under `dir`: files named `mutations.ts` or `*-mutations.ts`. */
function runners(dir: string): string[] {
	return readdirSync(join(APP, dir), { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) return entry.name === "node_modules" ? [] : runners(path);
		return /(^|-)mutations\.ts$/.test(entry.name) ? [path] : [];
	});
}

it("every path a mutation runner names exists", () => {
	const found = [...runners("plugins"), ...runners("test")];
	assert.ok(found.length > 20, `the runners found: ${found.length}`);
	const missing = found.flatMap((runner) =>
		[...readFileSync(join(APP, runner), "utf8").matchAll(/"((?:plugins|test|src|bench)\/[^"\s]+\.tsx?)"/g)]
			.map(([, path]) => path!)
			.filter((path) => !existsSync(join(APP, path)))
			.map((path) => `${runner} -> ${path}`),
	);
	assert.deepEqual(missing, []);
});

/** A runner's `--check` run: whether it passed, and what it printed. */
function checked(
	runner: string,
): Promise<{ readonly runner: string; readonly passed: boolean; readonly output: string }> {
	return new Promise((resolve) => {
		execFile(
			process.execPath,
			["--conditions=source", "--disable-warning=ExperimentalWarning", runner, "--check"],
			{ cwd: APP, timeout: 120_000 },
			(error, stdout, stderr) => resolve({ runner, passed: error === null, output: stdout + stderr }),
		);
	});
}

it("every rule's find is in its file exactly once, and its tests exist", async () => {
	const found = [...runners("plugins"), ...runners("test")].filter((runner) => /(^|\/)mutations\.ts$/.test(runner));
	const runs = await Promise.all(found.map(checked));
	const stale = runs.flatMap(({ runner, passed, output }) => (passed ? [] : [`${runner}:\n${output.trim()}`]));
	assert.deepEqual(stale, []);
});
