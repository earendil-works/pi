// The test process's startup rules, on the shared mutation runner (testing.md rule 12).

import { mutate } from "../mutate.ts";

await mutate([
	{
		rule: "the test server reads host exports from its loaded modules",
		file: "src/api/v1/testing/host-exports.ts",
		find: "{ ...SERVER_MODULES, ...WORKER_MODULES }",
		replace: "{}",
		tests: ["test/startup/host-exports.test.ts"],
		fails: "no bundle to read the exports of",
	},
]);
