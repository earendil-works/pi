// The test process's startup rules, on the shared mutation runner (testing.md rule 12).

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Mutation, mutate } from "../mutate.ts";

const rules: Mutation[] = [
	{
		rule: "the test server reads host exports from its loaded modules",
		file: "src/api/v1/testing/host-exports.ts",
		find: "{ ...SERVER_MODULES, ...WORKER_MODULES }",
		replace: "{}",
		tests: ["test/host-exports.test.ts"],
		fails: "no bundle to read the exports of",
	},
	{
		rule: "each process checks the kept page's input bytes before reuse",
		file: "src/api/v1/testing/page-build.ts",
		find: 'if (createHash("sha256").update(readFileSync(file)).digest("hex") !== hash) return undefined;',
		replace: "",
		tests: ["test/page-build.test.ts"],
		fails: "rebuild after a source edit of the same size",
	},
	{
		rule: "the page build key includes the resolved conditions",
		file: "src/api/v1/testing/page-build.ts",
		find: "request.resolution.conditions,",
		replace: "",
		tests: ["test/page-build.test.ts"],
		fails: "a different request needs its own build",
	},
	{
		rule: "testServer skips a checkout's base scans unless asked",
		file: "src/api/v1/testing/test-server.ts",
		find: 'const recorded = !INSTALLED && options.bases === "recorded";',
		replace: 'const recorded = !INSTALLED && options.bases !== "installed";',
		tests: ["test/testing-bases.test.ts"],
		fails: "2 !== 0",
	},
	{
		rule: "a plugin-only apply refuses assertions on the base comparison",
		file: "src/api/v1/testing/test-server.ts",
		find: "return recorded ? result : pluginApply(result);",
		replace: "return result;",
		tests: ["test/testing-bases.test.ts"],
		fails: "Missing expected exception",
	},
	{
		rule: "each fresh test server takes the run's compiled code",
		file: "src/server.ts",
		find: 'options.codeCache ?? new CodeCache(join(dirs.cache, "v8"))',
		replace: 'new CodeCache(join(dirs.cache, "v8"))',
		tests: ["test/server-code.test.ts"],
		fails: "a fresh server used the run's compiled code",
	},
	{
		rule: "a supplied data directory keeps its private code cache",
		file: "src/api/v1/testing/test-server.ts",
		find: "options.dataDir === undefined ? SERVER_CODE : undefined",
		replace: "SERVER_CODE",
		tests: ["test/server-code.test.ts"],
		fails: "a caller's data directory kept its own cache",
	},
];

// mutate runs its checks without the test runner. Give those processes a run's private folder for the shared builds.
const run = await mkdtemp(join(tmpdir(), "roam-startup-"));
try {
	process.env.PI_ROAM_TEST_JOB = join(run, "job-0");
	await mutate(rules);
} finally {
	await rm(run, { recursive: true, force: true });
}
