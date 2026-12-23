// The runner on component test files (`scripts/test.ts`, `scripts/component-group.ts`), each case a run of its own over
// the two of `test/component-tests/run/`: they share a process, count as component files and are timed each; a failure
// names its file and the command that runs that case alone, which does; `--name` picks among all of them; without browser
// tests asked for they are skipped, and the run says so.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { BROWSER_SKIP } from "@earendil-works/pi-roam/v1/testing";

const ROAM = join(import.meta.dirname, "..");
const ONE = "test/component-tests/run/one.test.tsx";
const TWO = "test/component-tests/run/two.test.tsx";
/** The case of `one.test.tsx` that fails when asked to. */
const FAILS = "a suite fails when asked \\(one's\\)$";

let folder = "";
before(async () => {
	folder = await mkdtemp(join(tmpdir(), "runner-"));
});
after(() => rm(folder, { recursive: true, force: true }));

/** Runs `command` (a shell's) in apps/roam with `env` over this process's; its exit code and output. */
function run(command: string, env: NodeJS.ProcessEnv, signal: AbortSignal) {
	const { NODE_TEST_CONTEXT: _context, PI_ROAM_TEST_JOB: _job, PI_ROAM_TEST_GROUP: _group, ...own } = process.env;
	return new Promise<{ readonly code: number; readonly output: string }>((resolve) =>
		execFile(
			"/bin/sh",
			["-c", command],
			{ cwd: ROAM, env: { ...own, ...env }, signal, maxBuffer: 1 << 26 },
			(error, stdout, stderr) => resolve({ code: error === null ? 0 : 1, output: stdout + stderr }),
		),
	);
}

describe("the runner on component tests", () => {
	it("skips them without browser tests asked for, and says so", async (t) => {
		const { code, output } = await run(`npm test -- ${ONE} ${TWO}`, { PI_ROAM_BROWSER_TESTS: undefined }, t.signal);
		assert.equal(code, 0, output);
		assert.match(output, /0 files .*, 2 component files \(skipped without browser tests\), 0 stand-in files/);
		assert.match(output, /ℹ pass 0\nℹ fail 0/);
	});

	it("refuses a group's seconds that are none, running nothing", async (t) => {
		for (const bad of ["bad", "-1", "Infinity", "''"]) {
			const { code, output } = await run(`npm test -- ${ONE} --component-seconds=${bad}`, {}, t.signal);
			assert.equal(code, 1, output);
			assert.match(output, /--component-seconds takes seconds/);
		}
	});

	it("runs them in one process and records each one's seconds", { skip: BROWSER_SKIP }, async (t) => {
		const timings = join(folder, "timings.json");
		const { code, output } = await run(`npm test -- ${ONE} ${TWO} --record --timings ${timings}`, {}, t.signal);
		assert.equal(code, 0, output);
		assert.equal(output.match(/^✔ components-/gm)?.length, 1, output);
		assert.match(output, /ℹ pass 3\nℹ fail 0/);
		const recorded = JSON.parse(await readFile(timings, "utf8")) as Record<string, { readonly seconds: number }>;
		assert.deepEqual(Object.keys(recorded).sort(), [ONE, TWO]);
		assert.ok(Object.values(recorded).every(({ seconds }) => seconds > 0));
	});

	it("names a failure's file, and the command that runs it alone", { skip: BROWSER_SKIP }, async (t) => {
		const failing = { PI_ROAM_TEST_FAILS: "yes" };
		const { code, output } = await run(`npm test -- ${ONE} ${TWO} --shuffle 7`, failing, t.signal);
		assert.equal(code, 1, output);
		assert.match(output, /ℹ pass 2\nℹ fail 1/);
		assert.match(output, /test\/component-tests\/run\/one\.test\.tsx: a suite > fails when asked \(one's\)/);
		const command = /alone: (npm test -- .*)$/m.exec(output)?.[1];
		assert.ok(command !== undefined, output);
		const alone = await run(command, failing, t.signal);
		assert.equal(alone.code, 1, alone.output);
		assert.match(alone.output, /1 component files/);
		assert.match(alone.output, /ℹ tests 1\nℹ pass 0\nℹ fail 1/, alone.output);
	});

	it("runs the cases --name picks, of every file", { skip: BROWSER_SKIP }, async (t) => {
		const { code, output } = await run(`npm test -- ${ONE} ${TWO} --name '^draws|draws \\(one'`, {}, t.signal);
		assert.equal(code, 0, output);
		assert.match(output, /ℹ tests 2\nℹ pass 2\nℹ fail 0/, output);
		const { output: other } = await run(`npm test -- ${TWO} --name "${FAILS}"`, {}, t.signal);
		assert.match(other, /ℹ tests 0\nℹ pass 0/, other);
	});
});
