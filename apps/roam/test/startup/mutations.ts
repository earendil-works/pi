// The test process's startup rules, on the shared mutation runner (testing.md rule 12).

import { mutate } from "../mutate.ts";

await mutate([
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
]);
