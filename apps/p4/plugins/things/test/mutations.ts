// The mutation check (testing.md rule 12) for the party picker's candidate registry and owner discovery.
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
	{
		rule: "people discovery is owner-only",
		file: "plugins/things/server.ts",
		find: 'import { admitOwner } from "@earendil-works/p4/v1/server";',
		replace:
			'import { allow, constant } from "@earendil-works/p4/v1";\nconst admitOwner = () => constant(allow({}));',
		tests: ["plugins/things/test/party-picker-discovery.test.ts"],
		fails: "only an owner may discover people",
	},
	{
		rule: "failed people listings are not empty listings",
		file: "plugins/things/server.ts",
		find: "return { source, rows: null };",
		replace: "return { source, rows: [] };",
		tests: ["plugins/things/test/party-picker-discovery.test.ts"],
		fails: "a failed source has no rows or provider errors in the reply",
	},
]);
