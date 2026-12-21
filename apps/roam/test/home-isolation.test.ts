// No test works in the real home: each fixture that starts a server gives This device a home of its own (`testServer`,
// `testPlugin`, `starting`, the sessions' and environments' worlds; a launched `pi-roam` gets `homeEnv`'s `HOME`). The
// files using them run in a child whose `HOME` (on Windows `USERPROFILE`) is an empty folder, with `LOCALAPPDATA` below
// it, and whose `XDG_*` variables name folders in another empty folder; both are still empty after.
// roam-test: heavy (launches a copy of Pi Roam or applies with builds: a few at once, scripts/test-plan.ts)

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { XDG_VARIABLES } from "../src/files.ts";
import { envWithHome } from "./support.ts";

/** The app's folder: the child runs there, as `npm test` does. */
const APP = fileURLToPath(new URL("..", import.meta.url));

/**
 * A file per fixture: sessions made (`testServer`, the sessions' world), a machine's folders listed (`testPlugin`, the
 * environments' world), a launched `pi-roam` writing into its home (`launch`, `homeEnv`); `starting`'s home is
 * `test/server-home.test.ts`'s own case.
 */
const FILES = [
	"test/testing-home.test.ts",
	"plugins/environments/test/hosts.test.ts",
	"plugins/sessions/test/recent.test.ts",
	"test/launch-home.test.ts",
];

/** The files' run takes about a minute alone and minutes at the gates' load: a case of builds (testing.md rule 3). */
const BUILDS = { timeout: 600_000 };

it("leaves an empty HOME empty: the fixtures' sessions and listings work in homes of their own", BUILDS, async (t) => {
	const home = await mkdtemp(join(tmpdir(), "pi-roam-empty-home-"));
	const xdg = await mkdtemp(join(tmpdir(), "pi-roam-empty-xdg-"));
	t.after(() => rm(home, { recursive: true, force: true }));
	t.after(() => rm(xdg, { recursive: true, force: true }));
	const variables = Object.fromEntries(Object.values(XDG_VARIABLES).map((name) => [name, join(xdg, name)]));
	const child = spawn(
		process.execPath,
		["--conditions=source", "--disable-warning=ExperimentalWarning", "--test", "--test-timeout=120000", ...FILES],
		// A run of its own: `node --test` inside a test reports to its parent's runner when it finds the parent's context.
		{
			cwd: APP,
			env: { ...envWithHome(home), ...variables, LOCALAPPDATA: join(home, "Local"), NODE_TEST_CONTEXT: undefined },
			stdio: ["ignore", "pipe", "pipe"],
		},
	);
	t.after(() => void child.kill("SIGTERM"));
	const output: string[] = [];
	child.stdout.on("data", (chunk: Buffer) => output.push(chunk.toString()));
	child.stderr.on("data", (chunk: Buffer) => output.push(chunk.toString()));
	const code = await new Promise<number | null>((resolve) => child.once("exit", resolve));
	// HOME first: a fixture that fell back to it also fails its own file.
	assert.deepEqual(await readdir(home), [], "nothing written into HOME");
	assert.deepEqual(await readdir(xdg), [], "nothing written into the XDG folders");
	assert.equal(code, 0, `the files pass with an empty HOME:\n${output.join("").slice(-4000)}`);
});
