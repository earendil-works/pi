// The runner on component test files (`scripts/test.ts`, `scripts/component-group.ts`), each case a run of its own over
// the two of `test/component-tests/run/`: they share a process, count as component files and are timed each; a failure
// names its file and the command that runs that case alone, which does; `--name` picks among all of them; several
// processes share one bundle, and a file that can't be bundled fails alone; they run without
// browser tests asked for, and where the machine has no Chromium they are skipped, and the run ends saying what did not
// run and how to get it.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { access, mkdir, mkdtemp, readFile, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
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

/** Where `name` is on this process's PATH. */
async function found(name: string): Promise<string> {
	for (const path of process.env.PATH!.split(delimiter).map((each) => join(each, name)))
		if (
			await access(path).then(
				() => true,
				() => false,
			)
		)
			return path;
	throw new Error(`no ${name} on the PATH`);
}

describe("the runner on component tests", () => {
	it("says what a machine without a Chromium did not run, and how to get one", async (t) => {
		const bin = join(folder, "bin");
		await mkdir(bin);
		// All a run needs, and no browser: neither here nor in this home.
		for (const name of ["node", "npm", "sh", "git"]) await symlink(await found(name), join(bin, name));
		const env = { PATH: bin, HOME: folder, CHROMIUM_BIN: undefined, PI_ROAM_BROWSER_TESTS: "1" };
		const { code, output } = await run(`npm test -- ${ONE} ${TWO} test/viewport.test.ts`, env, t.signal);
		assert.equal(code, 0, output);
		assert.match(output, /ℹ pass 0\nℹ fail 0/);
		assert.match(
			output,
			/NOT RUN: 2 component test files and the browser cases of 1 files: this machine has no Chrome or Chromium\. Install one \(`npx playwright install chromium`\)/,
		);
	});

	it(
		"runs them without browser tests asked for, and says which cases wait for that",
		{ skip: BROWSER_SKIP },
		async (t) => {
			const env = { PI_ROAM_BROWSER_TESTS: undefined };
			const { code, output } = await run(`npm test -- ${ONE} test/viewport.test.ts`, env, t.signal);
			assert.equal(code, 0, output);
			assert.match(output, /^✔ components-/m);
			assert.match(output, /NOT RUN: the browser cases of 1 files: ask for them with PI_ROAM_BROWSER_TESTS=1\./);
		},
	);

	it("refuses a group's seconds that are none, running nothing", async (t) => {
		for (const bad of ["bad", "-1", "Infinity", "''"]) {
			const { code, output } = await run(`npm test -- ${ONE} --component-seconds=${bad}`, {}, t.signal);
			assert.equal(code, 1, output);
			assert.match(output, /--component-seconds takes seconds/);
		}
	});

	it("refuses a slowdown that is none, and runs under one", { skip: BROWSER_SKIP }, async (t) => {
		const refused = await run(`npm test -- ${ONE} --slow-pages fast`, {}, t.signal);
		assert.equal(refused.code, 1, refused.output);
		assert.match(refused.output, /--slow-pages takes how many times slower \(6\), not fast/);
		const { code, output } = await run(`npm test -- ${ONE} --slow-pages 2`, {}, t.signal);
		assert.equal(code, 0, output);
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

	it("bundles them once for several processes, and leaves nothing running", { skip: BROWSER_SKIP }, async (t) => {
		const { code, output } = await run(`npm test -- ${ONE} ${TWO} --ungrouped`, {}, t.signal);
		assert.equal(code, 0, output);
		assert.equal(output.match(/^✔ components-/gm)?.length, 2, output);
		assert.match(output, /ℹ pass 3\nℹ fail 0/);
		assert.doesNotMatch(output, /processes the run left/);
	});

	it("runs a file beside one that can't be bundled, which fails alone", { skip: BROWSER_SKIP }, async (t) => {
		const broken = "test/component-tests/unbundled.tsx";
		const { code, output } = await run(`npm test -- ${ONE} ${broken} --ungrouped`, {}, t.signal);
		assert.equal(code, 1, output);
		assert.equal(output.match(/^✔ components-/gm)?.length, 1, output);
		assert.match(output, /unbundled\.tsx did not load: Error: Build failed/);
		assert.match(output, /ℹ jobs failed 1/);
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
