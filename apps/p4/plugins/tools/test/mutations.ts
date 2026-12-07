// The mutation check (testing.md rule 12; `test/mutate.ts`) for the tools plugin's rules ([ERNDL-1268 Coding
// Tools](https://linear.app/earendil/issue/ERNDL-1268); switches as state, [ERNDL-1503](https://linear.app/earendil/issue/ERNDL-1503)):
// the coding tools kind's declaration, its server, its harness part and its Settings part.
// Run by hand (through `heavy.sh test`), not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/tools/test/mutations.ts

import { type Mutation, mutate } from "../../../test/mutate.ts";

const T = "plugins/tools";
const CONTRACT = [`${T}/test/contract.test.ts`];
const WORKER = [`${T}/test/worker.test.ts`];
const E2E = [`${T}/test/e2e.test.ts`];
const WEB = [`${T}/test/web.test.ts`];

/** The mutations, one per rule. */
const MUTATIONS: readonly Mutation[] = [
	{
		rule: "Read is for everyone, people included",
		file: `${T}/contract.ts`,
		find: 'read: { label: messages.message("tickRead"), gives: ["disabled"], atLeast: viewer },',
		replace: 'read: { label: messages.message("tickRead"), for: "agents", gives: ["disabled"], atLeast: viewer },',
		tests: CONTRACT,
	},
	{
		rule: "Use gives the agents Read",
		file: `${T}/contract.ts`,
		find: 'for: "agents", gives: ["read"], atLeast: viewer },',
		replace: 'for: "agents", atLeast: viewer },',
		tests: CONTRACT,
	},
	{
		rule: "Edit is the agents' only at Admin",
		file: `${T}/contract.ts`,
		find: 'gives: ["read", "setDisabled"],\n\t\t\tatLeast: { people: editor, agents: admin },',
		replace: 'gives: ["read", "setDisabled"],\n\t\t\tatLeast: editor,',
		tests: CONTRACT,
	},
	{
		rule: "the plugin seeds one in Pi, every tool on",
		file: `${T}/contract.ts`,
		find: 'seed: { name: "Coding tools", input: { disabled: [] } },',
		replace: "",
		tests: CONTRACT,
	},
	{
		rule: "the switches are stored deduplicated and sorted",
		file: `${T}/server.ts`,
		find: "disabled: [...new Set(disabled)].sort() });",
		replace: "disabled });",
		tests: WORKER,
		fails: "deduplicated and sorted",
	},
	{
		rule: "a thing's switches go with it",
		file: `${T}/server.ts`,
		find: "\t\t\tawait (await ctx.get(CodingToolsStore, {})).remove({ codingTools }, ctx);\n",
		replace: "",
		tests: WORKER,
		fails: "row === undefined",
	},
	{
		rule: "nothing held gives nothing",
		file: `${T}/worker.ts`,
		find: "if (nearest === undefined || use === undefined) return {};",
		replace: "if (nearest === undefined || use === undefined) return { tools: [] };",
		tests: WORKER,
		fails: "nothing held gives nothing",
	},
	{
		rule: "the last held thing, the nearest, decides",
		file: `${T}/worker.ts`,
		find: "const nearest = things.at(-1);",
		replace: "const nearest = things[0];",
		tests: WORKER,
		fails: "replaces Pi's whole",
	},
	{
		rule: "the tools switched off are not offered",
		file: `${T}/worker.ts`,
		find: "durable.filter((tool) => !disabled.includes(tool.name))",
		replace: "durable",
		tests: WORKER,
		fails: "leaves out the tools switched off",
	},
	{
		rule: "a switch flipped calls the part again",
		file: `${T}/worker.ts`,
		find: 'again: againWhen([use.disabled], (off) => [...off].sort().join(",")),',
		replace: "",
		tests: E2E,
		fails: "includes",
	},
	{
		rule: "a rename doesn't call the part again",
		file: `${T}/worker.ts`,
		find: '(off) => [...off].sort().join(",")',
		replace: "() => ({})",
		tests: WORKER,
		fails: "again.count()",
	},
	{
		rule: "the tools are offered to the model directly",
		file: `${T}/worker.ts`,
		find: "direct: true,",
		replace: "direct: undefined,",
		tests: WORKER,
		fails: "offered directly",
	},
	{
		rule: "a call checks the switch on the reference now",
		file: `${T}/worker.ts`,
		find: "if (use.disabled.value.includes(tool.name)) throw",
		replace: "if (use.disabled.value.includes(tool.name) && false) throw",
		tests: WORKER,
		fails: "bash is switched off here",
	},
	{
		rule: "a call on a denied or ended reference is refused: its grant is only its last state",
		file: `${T}/worker.ts`,
		find: 'const use = held.ref.state.value.kind === "live" ? withTicks(held.ref, "use") : undefined;',
		replace: 'const use = withTicks(held.ref, "use");',
		tests: WORKER,
		fails: "write is no longer given here",
	},
	{
		rule: "a call on a reference loading again runs once it is live",
		file: `${T}/worker.ts`,
		find: 'if (held.ref.state.value.kind === "loading") await settled(held.ref.state, context);\n',
		replace: "",
		tests: WORKER,
		fails: "write is no longer given here",
	},
	{
		rule: "a reference ending while a call waits out loading refuses the call",
		file: `${T}/worker.ts`,
		find: "\t} catch {\n\t\tcontext.abortSignal?.throwIfAborted();\n\t}",
		replace: "\t} finally {\n\t}",
		tests: WORKER,
		fails: "no longer given",
	},
	{
		rule: "read fits images with the worker's image processor",
		file: `${T}/worker.ts`,
		find: "createCodingTools({ images: self.registry(WorkerRuntime).value.images })",
		replace: "createCodingTools()",
		tests: E2E,
		fails: "no image processor is configured",
	},
	{
		rule: "shown read-only, the switches can't be switched",
		file: `${T}/switches.tsx`,
		find: 'const edit = readOnly ? undefined : withTicks(ref, "edit");',
		replace: 'const edit = withTicks(ref, "edit");',
		tests: WEB,
		fails: "data-disabled",
	},
	{
		rule: "a name switched off that no tool has stays switched off",
		file: `${T}/switches.tsx`,
		find: "onDone([...kept, ...off], () =>",
		replace: "onDone(off, () =>",
		tests: WEB,
		fails: "gone",
	},
];

await mutate(MUTATIONS);
