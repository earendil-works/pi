// The mutation check (testing.md rule 12; `test/mutate.ts`) for the tools plugin's rules ([ERNDL-1268 Coding
// Tools](https://linear.app/earendil/issue/ERNDL-1268)): the coding tools kind's declaration and its harness part.
// Run by hand (through `heavy.sh test`), not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/tools/test/mutations.ts

import { type Mutation, mutate } from "../../../test/mutate.ts";

const T = "plugins/tools";
const CONTRACT = [`${T}/test/contract.test.ts`];
const WORKER = [`${T}/test/worker.test.ts`];
const E2E = [`${T}/test/e2e.test.ts`];

/** The mutations, one per rule. */
const MUTATIONS: readonly Mutation[] = [
	{
		rule: "the ticks are for the agents only",
		file: `${T}/contract.ts`,
		find: 'bash: { label: messages.message("tickBash"), for: "agents" },',
		replace: 'bash: { label: messages.message("tickBash") },',
		tests: CONTRACT,
	},
	{
		rule: "a new link gives the agents all four ticks, and nobody else any",
		file: `${T}/contract.ts`,
		find: 'defaultTicks: { agents: ["read", "write", "edit", "bash"] },',
		replace: 'defaultTicks: { agents: ["read", "write", "edit"] },',
		tests: CONTRACT,
	},
	{
		rule: "only plugins make coding tools",
		file: `${T}/contract.ts`,
		find: 'makers: "plugin",',
		replace: 'make: { atLeast: "editor" },',
		tests: CONTRACT,
	},
	{
		rule: "the nearest coding tools replace farther ones",
		file: `${T}/contract.ts`,
		find: 'stacking: "nearest",',
		replace: "",
		tests: CONTRACT,
	},
	{
		rule: "nothing held gives nothing",
		file: `${T}/worker.ts`,
		find: "return nearest === undefined ? {} : { tools: codingTools(nearest, images) };",
		replace: "return { tools: nearest === undefined ? [] : codingTools(nearest, images) };",
		tests: WORKER,
		fails: "nothing held gives nothing",
	},
	{
		rule: "the last held thing, the nearest, decides",
		file: `${T}/worker.ts`,
		find: "const nearest = things.at(-1);",
		replace: "const nearest = things[0];",
		tests: E2E,
		fails: "the nearest thing's tools alone",
	},
	{
		rule: "the published grant decides which tools are offered",
		file: `${T}/worker.ts`,
		find: ".filter((tool) => held.granted.has(tool.name))",
		replace: "",
		tests: WORKER,
		fails: "the others without bash",
	},
	{
		rule: "the tools are offered to the model directly",
		file: `${T}/worker.ts`,
		find: "direct: true,",
		replace: "direct: undefined,",
		tests: WORKER,
		fails: "read offered directly",
	},
	{
		rule: "a call checks its tick on the reference now",
		file: `${T}/worker.ts`,
		find: "|| !live.granted.has(tool.name)) {",
		replace: ") {",
		tests: WORKER,
		fails: "write is no longer given here",
	},
	{
		rule: "a call on a denied or ended reference is refused: its grant is only its last state",
		file: `${T}/worker.ts`,
		find: 'if (live.state.value.kind !== "live" || !live.granted.has(tool.name)) {',
		replace: "if (!live.granted.has(tool.name)) {",
		tests: WORKER,
		fails: "write is no longer given here",
	},
	{
		rule: "a call on a loading reference waits until it settles, never trusting its last grant",
		file: `${T}/worker.ts`,
		find: 'if (live.state.value.kind === "loading") await settled(live.state, context);\n\t\t\t\tif (live.state.value.kind !== "live" || ',
		replace: 'if ((live.state.value.kind !== "live" && live.state.value.kind !== "loading") || ',
		tests: WORKER,
		fails: "write is no longer given here",
	},
	{
		rule: "a call on a reference loading again runs once it is live",
		file: `${T}/worker.ts`,
		find: 'if (live.state.value.kind === "loading") await settled(live.state, context);\n',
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
		find: "createCodingTools({ images })",
		replace: "createCodingTools()",
		tests: E2E,
		fails: "no image processor is configured",
	},
];

await mutate(MUTATIONS);
