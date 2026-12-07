// The mutation check (testing.md rule 12; `test/mutate.ts`) for the login import's rules. Run by hand, not by
// `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/login-import/test/mutations.ts [--rule=<rule>...]

import { type Mutation, mutate } from "../../../test/mutate.ts";

const L = "plugins/login-import";

/** The mutations, one per rule the design names. */
const MUTATIONS: readonly Mutation[] = [
	{
		rule: "ERNDL-1564: a key comes from the login shell's variables only, never the server's own environment",
		file: `${L}/sources.ts`,
		find: "?.filter((name) => variables[name] !== undefined) ?? [];",
		replace: "?? [];",
		tests: [`${L}/test/sources.test.ts`],
		fails: "the shell's own key and variable only, nothing of the server's process",
	},
	{
		rule: "ERNDL-1564: Anthropic's ANTHROPIC_AUTH_TOKEN is no API key",
		file: `${L}/sources.ts`,
		find: '!(providerType === "anthropic" && name === "ANTHROPIC_AUTH_TOKEN")',
		replace: "true",
		tests: [`${L}/test/sources.test.ts`],
		fails: "ANTHROPIC_AUTH_TOKEN alone gives no Anthropic key",
	},
	{
		rule: "ERNDL-1564: this device's place comes first, then an environment variable before auth.json",
		file: `${L}/found.ts`,
		find: '* 2 + (source.kind === "env" ? 0 : 1);',
		replace: '* 2 + (source.kind === "env" ? 1 : 0);',
		tests: [`${L}/test/found.test.ts`],
		fails: "this device's environment, then its auth.json, then the other machine",
	},
	{
		rule: "ERNDL-1564: a row carries a key's last four characters, never the key",
		file: `${L}/found.ts`,
		find: "last4: secret.slice(-4),",
		replace: "last4: secret,",
		tests: [`${L}/test/found.test.ts`],
		fails: "no row carries the key",
	},
	{
		rule: "ERNDL-1564: what find read is used once",
		file: `${L}/server.ts`,
		find: "\t\t\t\t\tkept = undefined;\n",
		replace: "",
		tests: [`${L}/test/server.test.ts`],
		fails: "a second hold finds nothing, and says so",
	},
	{
		rule: "ERNDL-1564: a pick held is the owner's finished sign-in of its provider's flow, with the key found",
		file: `${L}/server.ts`,
		find: "const flow = flowOf(kindOf(providerType));",
		replace: 'const flow = flowOf(kindOf("openai"));',
		tests: [`${L}/test/server.test.ts`],
		fails: "the owner's sign-in of Anthropic's flow, its credential the key found",
	},
];

await mutate(MUTATIONS);
