// A case that timed out names the waits it stopped in also when its suite's own teardown fails, as the hooks world's
// `closeChecked` does after such a case (its page logged an error; the server closed a link whose frames the gate
// held): node:test runs a suite's afterEach before `/v1/testing`'s and skips the rest once one fails. So the
// description starts at the case's timeout, before any teardown; the browser's waits are read before the teardown
// leaves or closes the page (the page's address, not `about:blank`), and the waits end, so the file ends by itself.
// A case names and ends its own waits only, never those of cases running beside it (`concurrency: true`), whether it
// passed, its teardown failed or it timed out. Each fixture of `test/timed-out/` runs under a `node --test` of its own,
// cases that depend on each other within one fixture, so each case here also runs alone (`--test-name-pattern`).
// A page stand-in case that timed out names the Testing Library waits it still waits for (one that answered is not
// named), by their lines and their source, and what its page reported (a rendered element logged, shown in one line: a
// `console.error` is no crash); a case after it runs. A page stand-in's wait fails at once once React reported an error
// on its page (a first render that threw, a render that threw while it waited), also for a page opened before each
// case, unless the page expects errors (`expectErrors`); a case after it runs. In a grouped run (the files in one
// process, `--test-isolation=none`, as the runner groups stand-ins) a case that timed out names its waits too, and no
// wait of a case goes on past its case's end: not one it stopped in, not one its code begins after its timeout, not one
// it didn't await; so nothing of it runs on in the next file's cases.
// The browser's cases are skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BROWSER_SKIP } from "@earendil-works/pi-roam/v1/testing";

/**
 * Runs the fixture `name` (or the fixtures, in order) of `test/timed-out/` under `node --test` (with `args` before it)
 * to its natural end (nothing may keep it alive), killed when `signal` aborts (this case timed out): whether it passed,
 * and what it printed.
 */
function run(
	name: string | readonly string[],
	signal: AbortSignal,
	args: readonly string[] = [],
): Promise<{ readonly passed: boolean; readonly output: string }> {
	return new Promise((resolve) => {
		execFile(
			process.execPath,
			[
				"--conditions=source",
				"--disable-warning=ExperimentalWarning",
				...args,
				"--test",
				...[name].flat().map((each) => join(import.meta.dirname, "timed-out", each)),
			],
			// A run of its own: not a test file reporting to this file's runner.
			{ env: { ...process.env, NODE_TEST_CONTEXT: undefined }, signal },
			(error, stdout, stderr) => resolve({ passed: error === null, output: stdout + stderr }),
		);
	});
}

describe("a case that timed out, its teardown failing", () => {
	it("names the eventually it stopped in, and the file ends", async (t) => {
		const { passed, output } = await run("eventually.ts", t.signal);
		assert.equal(passed, false, output);
		assert.ok(
			output.includes(
				'stops in a wait: the waits it began, the last where it stopped:\n  eventually: "never" did not pass',
			),
			output,
		);
	});

	it(
		"names the browser's wait it stopped in, read on the page before the teardown left it, and the file ends",
		{
			skip: BROWSER_SKIP,
		},
		async (t) => {
			const { passed, output } = await run("hooks-world.ts", t.signal);
			assert.equal(passed, false, output);
			assert.match(
				output,
				/stops in a wait: stopped waiting in the browser for:\n {2}document\.querySelector\("\[data-never\]"\) !== null \(at \/_pi-roam\/signed-in, screenshot /,
			);
		},
	);
});

it("names the wait even when the page cannot answer and says what held it", { skip: BROWSER_SKIP }, async (t) => {
	const { passed, output } = await run("renderer.ts", t.signal);
	assert.equal(passed, false, output);
	assert.match(
		output,
		/popup: stopped waiting in the browser for:\n {2}window.never \(at blank, screenshot .*, another tab open: about:blank\)/,
		output,
	);
	assert.match(
		output,
		/modal: stopped waiting in the browser for:\n {2}the DevTools call Runtime.evaluate .*paused by alert/,
		output,
	);
});

describe("a page stand-in case that timed out", () => {
	it("names the Testing Library waits it began by line and source (a helper's with its caller's), and its page's errors", async (t) => {
		// Run as `npm run test:page` runs a file: forced to exit at its end.
		const { passed, output } = await run("page-wait.tsx", t.signal, [
			"--import",
			"@earendil-works/pi-roam/v1/testing/page",
			"--test-force-exit",
		]);
		assert.equal(passed, false, output);
		assert.ok(
			output.includes(
				'stops in a page wait: the waits it began, the last where it stopped:\n  at test/timed-out/page-wait.tsx:12: await waitFor(() => assert.ok(document.querySelector("[data-never]") !== null, "never drawn"));',
			),
			output,
		);
		assert.ok(
			output.includes(
				'stops in a helper\'s page wait: the waits it began, the last where it stopped:\n  at test/timed-out/page-wait.tsx:16: const shows = (selector: string) => waitFor(() => assert.ok(document.querySelector(selector) !== null, selector));\n    from test/timed-out/page-wait.tsx:19: await shows("[data-never]");',
			),
			output,
		);
		assert.ok(
			output.includes(
				'stops in a wait after one that answered: the waits it began, the last where it stopped:\n  at test/timed-out/page-wait.tsx:24: await waitFor(() => assert.ok(document.querySelector("[data-later]") !== null, "the later wait"));\n',
			),
			output,
		);
		assert.doesNotMatch(output, /the answered wait/, "a wait that answered is not printed");
		assert.ok(
			output.includes(
				"stops in a wait after its page reported a rendered element: the waits it began, the last where it stopped:\n  pageStandIns: the page reported an error:\n    [ 'button failed:', [HTMLButtonElement] ]\n",
			),
			output,
		);
		assert.match(output, /✔ runs after a case whose page reported a rendered element/);
		assert.ok(
			output.includes(
				"stops in a wait on a page that reported nothing: the waits it began, the last where it stopped:\n  pageStandIns: the page reported no error\n  at test/timed-out/page-wait.tsx:",
			),
			output,
		);
	});
});

describe("a page stand-in whose view crashed", () => {
	it("fails each wait at once, naming the error, unless the page expects errors; a case after it runs", async (t) => {
		const { passed, output } = await run("page-error.tsx", t.signal, [
			"--import",
			"@earendil-works/pi-roam/v1/testing/page",
			"--test-force-exit",
		]);
		assert.equal(passed, false, output);
		assert.doesNotMatch(output, /timed out|the waits it began/, output);
		for (const [name, error] of [
			["fails its wait at once after its page's first render threw", "Error: the render threw"],
			["fails its wait at once when its page reports an error while it waits", "Error: the later render threw"],
			["fails its wait at once after the render it asked threw", "Error: the render threw"],
		] as const) {
			assert.match(output, new RegExp(`✖ ${escaped(name)} \\(\\d`), output);
			assert.ok(
				output.includes(
					`pageStandIns: a view crashed (React reported an error), so the wait fails at once: ${error}`,
				),
				output,
			);
		}
		assert.ok(
			output.includes("at test/timed-out/page-error.tsx:20: await waitFor(() => assert.ok("),
			"the failure names the wait",
		);
		assert.match(output, /✔ waits on past a crash on a page that expects errors/);
		assert.match(output, /✔ runs after a case whose wait failed at once/);
	});
});

describe("a grouped run of page stand-ins", () => {
	it("names the waits of a case that timed out, and no wait of a case goes on into the next file", async (t) => {
		const { passed, output } = await runGroup(["grouped-first.tsx", "grouped-next.tsx"], t.signal);
		assert.equal(passed, false, output);
		assert.ok(
			output.includes(
				'A times out in a wait for what the next file draws: the waits it began, the last where it stopped:\n  at test/timed-out/grouped-first.tsx:12: await waitFor(() => assert.ok(document.querySelector("[data-next]") !== null, "the next file\'s element"));',
			),
			output,
		);
		assert.match(output, /✔ C passes leaving a wait it didn't await/, output);
		assert.match(output, /✔ draws what the first file's cases waited for, and none goes on/, output);
	});

	it("runs a file's root hooks for its own cases only", async (t) => {
		const { passed, output } = await runGroup(["root-hooks-first.tsx", "root-hooks-next.tsx"], t.signal);
		assert.equal(passed, true, output);
		assert.match(output, /ℹ pass 4\n/, output);
	});
});

/** Runs the fixtures `names` as the runner runs a group of stand-ins: one process, a suite per file. */
function runGroup(
	names: readonly string[],
	signal: AbortSignal,
): Promise<{ readonly passed: boolean; readonly output: string }> {
	const entry = fileURLToPath(new URL("../scripts/stand-in-group.ts", import.meta.url));
	const files = names.map((name) => join(import.meta.dirname, "timed-out", name));
	return new Promise((resolve) => {
		execFile(
			process.execPath,
			[
				"--conditions=source",
				"--disable-warning=ExperimentalWarning",
				"--import",
				"@earendil-works/pi-roam/v1/testing/page",
				"--test-force-exit",
				"--test-reporter=spec",
				entry,
			],
			{
				env: {
					...process.env,
					NODE_TEST_CONTEXT: undefined,
					PI_ROAM_TEST_ENTRY: entry,
					PI_ROAM_TEST_GROUP: JSON.stringify(files),
				},
				signal,
			},
			(error, stdout, stderr) => resolve({ passed: error === null, output: stdout + stderr }),
		);
	});
}

/** `text` matched as it is in a regular expression. */
function escaped(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

describe("cases side by side", () => {
	it("each names and ends its own waits only: a teardown that failed and a timeout leave the others' alone", async (t) => {
		const { passed, output } = await run("siblings.ts", t.signal);
		assert.equal(passed, false, output);
		for (const sibling of ["D waits beside C until C ended", "F waits beside E until E ended"]) {
			assert.match(output, new RegExp(`✔ ${sibling}`), output);
		}
		assert.ok(
			output.includes(
				'E stops in a wait: the waits it began, the last where it stopped:\n  eventually: "E" did not pass\n',
			),
			output,
		);
		assert.doesNotMatch(output, /"[DF]" did not pass|C passes, its teardown fails: the waits/, output);
	});

	it("a case that passed leaves the eventually of one beside it alone", async (t) => {
		const { passed, output } = await run("beside.ts", t.signal);
		assert.equal(passed, true, output);
		assert.match(output, /✔ B waits until A ended: its eventually goes on/, output);
		assert.doesNotMatch(output, /the waits it began/, output);
	});

	it("a case that passed leaves the browser wait of one beside it alone", { skip: BROWSER_SKIP }, async (t) => {
		const { passed, output } = await run("beside-browser.ts", t.signal);
		assert.equal(passed, true, output);
		assert.match(output, /✔ B waits until A ended: its wait goes on, and its page's reload is not held/, output);
		assert.doesNotMatch(output, /stopped waiting in the browser/, output);
	});
});
