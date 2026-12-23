// A case that timed out names the waits it stopped in also when its suite's own teardown fails, as the hooks world's
// `closeChecked` does after such a case (its page logged an error; the server closed a link whose frames the gate
// held): node:test runs a suite's afterEach before `/v1/testing`'s and skips the rest once one fails. So the
// description starts at the case's timeout, before any teardown; the browser's waits are read before the teardown
// leaves or closes the page (the page's address, not `about:blank`), and the waits end, so the file ends by itself.
// A case names and ends its own waits only, never those of cases running beside it (`concurrency: true`), whether it
// passed, its teardown failed or it timed out. Each fixture of `test/timed-out/` runs under a `node --test` of its own,
// cases that depend on each other within one fixture, so each case here also runs alone (`--test-name-pattern`).
// A wait that ends with its case (`pending`) goes on past no end of it: not one the case stopped in, not one its code
// begins after its timeout, not one it didn't await; so nothing of it runs on in the next case.
// The browser's cases are skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { join } from "node:path";
import { describe, it } from "node:test";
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

it("ends the waits that end with their case at its end, whatever it was: none goes on into the next", async (t) => {
	const { passed, output } = await run("pending.ts", t.signal);
	assert.equal(passed, false, output);
	assert.ok(
		output.includes("A times out in a wait: the waits it began, the last where it stopped:\n  what never comes\n"),
		output,
	);
	assert.match(output, /✔ C passes leaving a wait it didn't await/, output);
	assert.match(output, /✔ the case after them finds that none goes on/, output);
});

/** `text` matched as it is in a regular expression. */
function _escaped(text: string): string {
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
