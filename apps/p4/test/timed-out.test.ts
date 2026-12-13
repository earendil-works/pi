// A case that timed out names the waits it stopped in also when its suite's own teardown fails, as the hooks world's
// `closeChecked` does after such a case (its page logged an error; the server closed a link whose frames the gate
// held): node:test runs a suite's afterEach before `/v1/testing`'s and skips the rest once one fails. So the
// description starts at the case's timeout, before any teardown; the browser's waits are read before the teardown
// leaves or closes the page (the page's address, not `about:blank`), and the waits end, so the file ends by itself.
// Each fixture of `test/timed-out/` runs under a `node --test` of its own. The browser's case is skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BROWSER_SKIP } from "@earendil-works/p4/v1/testing";

/**
 * Runs the fixture `name` of `test/timed-out/` under `node --test` to its natural end (nothing may keep it alive), killed
 * when `signal` aborts (this case timed out). Its exit code and output.
 */
async function run(
	name: string,
	signal: AbortSignal,
): Promise<{ readonly code: number | null; readonly output: string }> {
	const child = spawn(
		process.execPath,
		[
			"--conditions=source",
			"--disable-warning=ExperimentalWarning",
			"--test",
			join(import.meta.dirname, "timed-out", name),
		],
		// A run of its own: not a test file reporting to this file's runner.
		{ env: { ...process.env, NODE_TEST_CONTEXT: undefined }, stdio: ["ignore", "pipe", "pipe"], signal },
	);
	let output = "";
	const keep = (chunk: Buffer) => {
		output += chunk;
	};
	child.stdout.on("data", keep);
	child.stderr.on("data", keep);
	// The kill at `signal`'s abort comes as an `error` event (an AbortError): the exit that follows ends the wait below.
	child.on("error", () => {});
	const [code] = (await once(child, "exit")) as [number | null];
	return { code, output };
}

describe("a case that timed out, its teardown failing", () => {
	it("names the eventually it stopped in, and the file ends", async (t) => {
		const { code, output } = await run("eventually.ts", t.signal);
		assert.equal(code, 1, output);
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
			const { code, output } = await run("hooks-world.ts", t.signal);
			assert.equal(code, 1, output);
			assert.match(
				output,
				/stops in a wait: stopped waiting in the browser for:\n {2}document\.querySelector\("\[data-never\]"\) !== null \(at \/_p4\/signed-in, screenshot /,
			);
		},
	);
});
