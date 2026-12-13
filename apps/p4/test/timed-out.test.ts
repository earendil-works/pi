// A case that timed out names the waits it stopped in also when its suite's own teardown fails, as the hooks world's
// `closeChecked` does after such a case (its page logged an error; the server closed a link whose frames the gate
// held): node:test runs a suite's afterEach before `/v1/testing`'s and skips the rest once one fails. So the
// description starts at the case's timeout, before any teardown; the browser's waits are read before the teardown
// leaves or closes the page (the page's address, not `about:blank`), and the waits end, so the file ends by itself.
// A case names and ends its own waits only, never those of cases running beside it (`concurrency: true`), whether it
// passed, its teardown failed or it timed out. Each fixture of `test/timed-out/` runs under a `node --test` of its own.
// The browser's cases are skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { BROWSER_SKIP, Browser } from "@earendil-works/p4/v1/testing";
import { eventually } from "./until.ts";

/**
 * Runs the fixture `name` of `test/timed-out/` under `node --test` to its natural end (nothing may keep it alive), killed
 * when `signal` aborts (this case timed out): whether it passed, and what it printed.
 */
function run(name: string, signal: AbortSignal): Promise<{ readonly passed: boolean; readonly output: string }> {
	return new Promise((resolve) => {
		execFile(
			process.execPath,
			[
				"--conditions=source",
				"--disable-warning=ExperimentalWarning",
				"--test",
				join(import.meta.dirname, "timed-out", name),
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
				/stops in a wait: stopped waiting in the browser for:\n {2}document\.querySelector\("\[data-never\]"\) !== null \(at \/_p4\/signed-in, screenshot /,
			);
		},
	);
});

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

	describe("a case that passed while another waits", { concurrency: true }, () => {
		const cleaning = Promise.withResolvers<void>();
		const polling = Promise.withResolvers<void>();
		let aEnded = false;

		it("A passes, cleaning up while B waits", (t) => {
			t.after(async () => {
				cleaning.resolve();
				await polling.promise;
			});
			t.signal.addEventListener(
				"abort",
				() => {
					aEnded = true;
				},
				{ once: true },
			);
		});

		it("B waits until A ended: its eventually goes on", async () => {
			await cleaning.promise;
			await eventually(
				() => {
					polling.resolve();
					return aEnded ? "A ended" : "B";
				},
				(value) => value === "A ended",
			);
		});
	});

	describe("a case that passed while another waits in the browser", { skip: BROWSER_SKIP, concurrency: true }, () => {
		let page: Browser;
		before(async () => {
			page = await Browser.start();
		});
		after(() => page.close());
		const waiting = Promise.withResolvers<void>();
		const aEnded = Promise.withResolvers<void>();

		it("A passes while B waits", async (t) => {
			t.signal.addEventListener("abort", () => aEnded.resolve(), { once: true });
			await waiting.promise;
		});

		it("B waits until A ended: its wait goes on, and its page's reload is not held", async () => {
			const waited = page.wait("globalThis.passed === true");
			waiting.resolve();
			await aEnded.promise;
			await page.reload();
			await page.evaluate("globalThis.passed = true");
			await waited;
		});
	});
});
