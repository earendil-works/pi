// The mutation check (testing.md rule 12; `test/mutate.ts`) for the login import's rules. Run by hand, not by
// `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/login-import/test/mutations.ts [--rule=<rule>...]

import { type Mutation, mutate } from "../../../test/mutate.ts";

const L = "plugins/login-import";

/** The mutations, one per rule the design names. */
const MUTATIONS: readonly Mutation[] = [
	{
		rule: "ERNDL-1564: Anthropic's ANTHROPIC_AUTH_TOKEN is no API key",
		file: `${L}/env-variables.ts`,
		find: 'providerType === "anthropic" ? names.filter((name) => name !== "ANTHROPIC_AUTH_TOKEN") : names',
		replace: "names",
		tests: [`${L}/test/sources.test.ts`],
		fails: "ANTHROPIC_AUTH_TOKEN alone gives no Anthropic key",
	},
	{
		rule: "ERNDL-1564: an environment variable's place comes before auth.json",
		file: `${L}/found.ts`,
		find: "const RANK = { shell: 0, server: 1, pi: 2 } as const;",
		replace: "const RANK = { shell: 2, server: 1, pi: 0 } as const;",
		tests: [`${L}/test/found.test.ts`],
		fails: "the environment, then auth.json",
	},
	{
		rule: "ERNDL-1564: a row carries a secret's last four characters, never the secret",
		file: `${L}/found.ts`,
		find: "last4: secret.slice(-4),",
		replace: "last4: secret,",
		tests: [`${L}/test/found.test.ts`],
		fails: "no row carries a secret",
	},
	{
		rule: "ERNDL-1564: what find read is used once",
		file: `${L}/server.ts`,
		find: "\t\t\t\t\tif (found !== undefined && kept?.find === find) kept = undefined;\n",
		replace: "",
		tests: [`${L}/test/server.test.ts`],
		fails: "a second hold finds nothing, and says so",
	},
	{
		rule: "ERNDL-1564: a pick held is the owner's finished sign-in of its provider's flow, with the key found",
		file: `${L}/server.ts`,
		find: "const flow = flowOf(kindOf(picked.providerType));",
		replace: 'const flow = flowOf(kindOf("openai"));',
		tests: [`${L}/test/server.test.ts`],
		fails: "the owner's sign-in of Anthropic's flow, its credential the key found, its source the variable",
	},
];

await mutate(MUTATIONS);
