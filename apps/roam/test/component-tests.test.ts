// A component test's failures (`test/component-tests/failures.tsx`, run as an author runs one): an assertion's fails
// with Node's difference and its place in the `.tsx`; an error the page reported, and a view that crashed, fail their
// case though it asserted nothing of them; a page that fails to start leaves nothing for the next; a case that hangs
// says its wait, its place and what the page shows, and the next runs on a new page; so does one after a case that left
// a row on the server which nothing takes back. Skipped without `PI_ROAM_BROWSER_TESTS=1`.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { stripVTControlCharacters } from "node:util";
import { BROWSER_SKIP } from "@earendil-works/pi-roam/v1/testing";
import { chromiumPath } from "../src/api/v1/testing/chromium-path.ts";

describe("a component test's failures", { skip: BROWSER_SKIP }, () => {
	it("say what failed and where, and reach no other case", async (t) => {
		const output = await new Promise<string>((resolve) =>
			execFile(
				process.execPath,
				[
					"--conditions=source",
					"--disable-warning=ExperimentalWarning",
					"--import",
					"@earendil-works/pi-roam/v1/testing/register",
					"--test-force-exit",
					"--test-reporter=spec",
					"--test",
					join(import.meta.dirname, "component-tests", "failures.tsx"),
				],
				{
					env: {
						...process.env,
						NODE_TEST_CONTEXT: undefined,
						PI_ROAM_CASE_MS: "6000",
						PI_ROAM_KEPT_SERVERS: "log",
					},
					signal: t.signal,
				},
				(_error, stdout, stderr) => resolve(stripVTControlCharacters(stdout + stderr)),
			),
		);
		const [run, failures] = output.split("failing tests:") as [string, string];
		for (const passed of [
			"finds nothing of the case that failed to start",
			"runs after one that hung",
			"leaves a row nothing takes back",
			"finds no such row",
		])
			assert.ok(run.includes(`✔ ${passed}`), `${passed}: ${output}`);
		/** What the case `name` failed with. */
		const failure = (name: string) =>
			failures.split("✖ ").find((part) => part.startsWith(`${name} (`)) ??
			assert.fail(`${name} did not fail: ${output}`);
		const wrong = failure("fails an assertion");
		assert.match(wrong, /\+ {3}'Hello'\n\s+- {3}'Goodbye'/);
		assert.match(wrong, /at .*test\/component-tests\/failures\.tsx:22:/);
		assert.match(failure("reports an error of its page"), /the view said no/);
		assert.match(failure("crashes a view"), /no such row[\s\S]*failures\.tsx:3\d:/);
		assert.match(failure("fails to start"), /no address/);
		const hung = failure("hangs");
		assert.match(hung, /the case hangs in\s+at .*failures\.tsx:61:/);
		assert.match(hung, /and shows: Hello/);
		assert.match(output, /a new page: its case hung/);
		assert.match(output, /a new page: it still has pi\.preferences\.store/);
	});
});

describe("the Chromium of a page test", () => {
	it("is CHROMIUM_BIN's, else the PATH's, else the newest one Playwright downloaded, else none", async () => {
		const home = await mkdtemp(join(tmpdir(), "pi-roam-chromium-"));
		try {
			const made = async (path: string) => {
				await mkdir(dirname(join(home, path)), { recursive: true });
				await writeFile(join(home, path), "", { mode: 0o755 });
				return join(home, path);
			};
			const found = (env: NodeJS.ProcessEnv) => chromiumPath(env, "linux", home);
			assert.equal(found({ PATH: join(home, "bin") }), undefined);
			await made(".cache/ms-playwright/chromium-990/chrome-linux64/chrome");
			const newest = await made(".cache/ms-playwright/chromium-1260/chrome-linux64/chrome");
			assert.equal(found({ PATH: join(home, "bin") }), newest);
			const onPath = await made("bin/google-chrome");
			assert.equal(found({ PATH: join(home, "bin") }), onPath);
			assert.equal(found({ PATH: join(home, "bin"), CHROMIUM_BIN: "/opt/chrome" }), "/opt/chrome");
		} finally {
			await rm(home, { recursive: true, force: true });
		}
	});
});
