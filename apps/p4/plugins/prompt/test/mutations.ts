// The mutation check (testing.md rule 12; `test/mutate.ts`) for the prompt plugin's rules: the instructions kind's
// declaration, its server (the store, the first text, the value gone with the thing), its harness part's prompt
// section, its Settings form, and the starter instructions the coding plugin makes with a Coding and a project.
// Run by hand (through `heavy.sh test`; the page rule with `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`), not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/prompt/test/mutations.ts [--rule=<rule>...]

import { type Mutation, mutate } from "../../../test/mutate.ts";

const P = "plugins/prompt";
const C = "plugins/coding";
const SERVER = [`${P}/test/server.test.ts`];
const WORKER = [`${P}/test/worker.test.ts`];
const E2E = [`${P}/test/e2e.test.ts`];
const WEB = [`${P}/test/web.test.ts`];

/** The mutations, one per rule. */
const MUTATIONS: readonly Mutation[] = [
	{
		rule: "a text is saved to disk",
		file: `${P}/store.ts`,
		find: "\tpersist: true,\n",
		replace: "",
		tests: SERVER,
		fails: "-   text: 'Use pnpm.'",
	},
	{
		rule: "agents can never be given Edit",
		file: `${P}/contract.ts`,
		find: 'for: "people", gives: ["read", "set"]',
		replace: 'gives: ["read", "set"]',
		tests: SERVER,
		fails: "Missing expected rejection",
	},
	{
		rule: "Edit gives Read",
		file: `${P}/contract.ts`,
		find: 'gives: ["read", "set"]',
		replace: 'gives: ["set"]',
		tests: SERVER,
		fails: "Edit gives Read",
	},
	{
		rule: "by default the session's agent can read instructions",
		file: `${P}/contract.ts`,
		find: 'defaultTicks: { everyone: ["read"], agents: ["read"] },',
		replace: 'defaultTicks: { everyone: ["read"] },',
		tests: SERVER,
		fails: "things: nothing given here",
	},
	{
		rule: "a thing starts with the text given when made",
		file: `${P}/server.ts`,
		find: "if (input.text === undefined) return;",
		replace: "return;",
		tests: SERVER,
		fails: "'' !== 'Use pnpm.'",
	},
	{
		rule: "deleting a thing deletes its text",
		file: `${P}/server.ts`,
		find: "\t\t\tawait (await ctx.get(PromptStore, {})).clear({ thing }, ctx);\n",
		replace: "",
		tests: SERVER,
		fails: 'eventually: {"text":"gone"} did not pass',
	},
	{
		rule: "a saved text reaches everyone reading it",
		file: `${P}/server.ts`,
		find: "set: ({ text }, ctx) => store.set({ thing, text }, ctx),",
		replace: "set: async () => null,",
		tests: SERVER,
		fails: "the agent's text",
	},
	{
		rule: "the instructions reach the request in their own prompt section",
		file: `${P}/worker.ts`,
		find: 'key: "workspace_instructions",',
		replace: 'key: "instructions",',
		tests: E2E,
		fails: "-   'workspace_instructions'",
	},
	{
		rule: "a thing with an empty text is left out of the section",
		file: `${P}/worker.ts`,
		find: 'if (text === undefined || text === "") return [];',
		replace: "if (text === undefined) return [];",
		tests: WORKER,
		fails: 'name="Empty">',
	},
	{
		rule: "no prompt section when the session has no instructions",
		file: `${P}/worker.ts`,
		find: "things.length === 0 ? {} : { prompt: instructionsSection(things) },",
		replace: "({ prompt: instructionsSection(things) }),",
		tests: WORKER,
		fails: "key: 'workspace_instructions'",
	},
	{
		rule: "with every text empty the section renders nothing",
		file: `${P}/worker.ts`,
		find: "return texts.length === 0 ? undefined : [PREFACE, ...texts].join",
		replace: "return [PREFACE, ...texts].join",
		tests: WORKER,
		fails: "+ 'Project specific instructions:'",
	},
	{
		rule: "a thing's name is escaped in its tag",
		file: `${P}/worker.ts`,
		find: `.replaceAll('"', "&quot;")`,
		replace: "",
		tests: WORKER,
		fails: 'name="Rules "A"',
	},
	{
		rule: "the nearest instructions come last",
		file: `${P}/worker.ts`,
		find: "const texts = things.flatMap(",
		replace: "const texts = things.toReversed().flatMap(",
		tests: E2E,
		fails: 'did not match the regular expression /<instructions id="coding-rules"',
	},
	{
		rule: "a draft stays with its own thing when another thing's Settings opens in place",
		file: `${P}/instructions-settings.tsx`,
		find: "<InstructionsForm key={thing} set=",
		replace: "<InstructionsForm set=",
		tests: WEB,
		fails: "Project rules show their own text, not the draft",
	},
	{
		rule: "a Coding comes with Base instructions",
		file: `${C}/coding-kind.ts`,
		find: '\t\t\t\t{ kind: InstructionsKind, name: "Base instructions", input: {}, fixed: false },\n',
		replace: "",
		tests: [`${C}/test/server.test.ts`, `${C}/test/starter.test.ts`],
		fails: "'Base instructions',",
	},
	{
		rule: "a project comes with Project rules",
		file: `${C}/project.ts`,
		find: '\t\t\t\t\t{ kind: InstructionsKind, name: "Project rules", input: {}, fixed: false },\n',
		replace: "",
		tests: [`${C}/test/project.test.ts`],
		fails: "expected: [ [ 'Project rules', 0, 1 ] ]",
	},
];

await mutate(MUTATIONS);
