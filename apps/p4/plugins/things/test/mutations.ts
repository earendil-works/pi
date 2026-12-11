// The mutation check (testing.md rule 12) for the party picker candidates registry.
// Run: node --conditions=source --disable-warning=ExperimentalWarning plugins/things/test/mutations.ts

import { mutate } from "../../../test/mutate.ts";

await mutate([
	{
		rule: "inactive picker sources are left out",
		file: "plugins/things/server.ts",
		find: "orderedEntries(table, (source) => (source === undefined ? undefined : [source]))",
		replace: "orderedEntries(table, (source) => [source])",
		tests: ["plugins/things/test/party-picker-candidates.test.ts"],
		fails: "inactive sources are left out",
	},
	{
		rule: "all active picker sources are kept",
		file: "plugins/things/server.ts",
		find: "orderedEntries(table, (source) => (source === undefined ? undefined : [source]))",
		replace: "orderedEntries(table, (source) => (source === undefined ? undefined : [source])).slice(0, 1)",
		tests: ["plugins/things/test/party-picker-candidates.test.ts"],
		fails: "all active sources keep their origin",
	},
]);
