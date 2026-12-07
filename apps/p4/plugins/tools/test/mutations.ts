// The mutation check (testing.md rule 12; `test/mutate.ts`) for the tools plugin's rules (ERNDL-1268, ERNDL-1503):
// the coding tools kind's declaration, its server, its harness part, its Settings part and its make step.
// Run by hand (through `heavy.sh test`), not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/tools/test/mutations.ts

import { type Mutation, mutate } from "../../../test/mutate.ts";

const T = "plugins/tools";
const CONTRACT = [`${T}/test/contract.test.ts`];
const SERVER = [`${T}/test/server.test.ts`];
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
		rule: "disabled holds only the tools the kind knows",
		file: `${T}/contract.ts`,
		find: "export const Disabled = arr(CodingTool);",
		replace: "export const Disabled = arr(str({ max: 64 }));",
		tests: SERVER,
		fails: "Missing expected rejection",
	},
	{
		rule: "the switches read in the kind's order, each once",
		file: `${T}/server.ts`,
		find: "{ map: ({ disabled }) => inKindOrder(disabled) },",
		replace: "{ map: ({ disabled }) => disabled },",
		tests: SERVER,
		fails: "an older row read each once, in order",
	},
	{
		rule: "the switches are written in the kind's order, each once",
		file: `${T}/server.ts`,
		find: "tx.put(rows, { codingTools, disabled: inKindOrder(disabled) });",
		replace: "tx.put(rows, { codingTools, disabled });",
		tests: SERVER,
		fails: "the row as written",
	},
	{
		rule: "a thing's switches go with it",
		file: `${T}/server.ts`,
		find: "\t\t\tawait (await ctx.get(CodingToolsStore, {})).remove({ codingTools }, ctx);\n",
		replace: "",
		tests: SERVER,
		fails: "the switches gone with the thing",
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
		fails: "the session's own switches alone",
	},
	{
		rule: "the tools switched off are not offered",
		file: `${T}/worker.ts`,
		find: ".filter((tool) => !disabled.some((name) => name === tool.name))",
		replace: "",
		tests: WORKER,
		fails: "without the tools switched off",
	},
	{
		rule: "a switch flipped calls the part again",
		file: `${T}/worker.ts`,
		find: 'again: againWhen([use.disabled], (off) => CODING_TOOLS.filter((tool) => off.includes(tool)).join(",")),',
		replace: "",
		tests: WORKER,
		fails: "part.again is not a function",
	},
	{
		rule: "a rename doesn't call the part again",
		file: `${T}/worker.ts`,
		find: 'again: againWhen([use.disabled], (off) => CODING_TOOLS.filter((tool) => off.includes(tool)).join(",")),',
		replace: "again: againWhen<unknown, unknown>([use.disabled, nearest.ref.name], (value) => value),",
		tests: WORKER,
		fails: "a rename gave the part again",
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
		rule: "a call checks that its thing is still the one in effect",
		file: `${T}/worker.ts`,
		find: "if (!inEffect(held.thing)) throw",
		replace: "if (!inEffect(held.thing) && false) throw",
		tests: WORKER,
		fails: "Pi's tools refused once a nearer one applies",
	},
	{
		rule: "a call checks the switch on the reference now",
		file: `${T}/worker.ts`,
		find: "if (use.disabled.value.some((name) => name === tool.name)) {",
		replace: "if (use.disabled.value.some((name) => name === tool.name) && false) {",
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
		fails: "read only, off: none",
	},
	{
		rule: "a switch flipped in Settings switches its tool",
		file: `${T}/switches.tsx`,
		find: "edit.setDisabled(switched(off, tool, on), ctx)",
		replace: "edit.setDisabled([...off], ctx)",
		tests: WEB,
		fails: "bash switched off by its switch alone",
	},
	{
		rule: "the make step hands on the switches it was given",
		file: `${T}/switches.tsx`,
		find: "onReady({ disabled: [...off] })",
		replace: "onReady({ disabled: [] })",
		tests: WEB,
		fails: "made with Pi's bash off and write off",
	},
	{
		rule: "the make form keeps what it read of the thing it overrides once it can't read it",
		file: `${T}/switches.tsx`,
		find: "return start === undefined ? (",
		replace: "return off === undefined ? (",
		tests: WEB,
		fails: "the form kept once its source stopped answering",
	},
	{
		rule: "the make form is never blank: a source refused from the start starts all on",
		file: `${T}/switches.tsx`,
		find: 'else if (start === undefined && held.kind === "denied") setStart(ALL_ON);',
		replace: "",
		tests: WEB,
		fails: "the form shown though its source is refused",
	},
	{
		rule: "Override here's make form starts from the switches of the thing it overrides",
		file: `${T}/switches.tsx`,
		find: "<FromThing {...props} thing={overrides} />",
		replace: "<MakeForm {...props} start={ALL_ON} />",
		tests: WEB,
		fails: "switchable, off: bash",
	},
	{
		rule: "ERNDL-1547: a coding tools make on the session's path answers where it applies from the harness's give",
		file: "plugins/tools/agent-tools.ts",
		find: 'const applies = made.onPath ? APPLIES[await given(CodingToolsKind, made.codingTools, context)] : "elsewhere";',
		replace: 'const applies = made.onPath ? "in-effect" : "in-effect";',
		tests: ["plugins/tools/test/agent-tools.test.ts"],
	},
	{
		rule: "ERNDL-1547: a coding tools switch without Edit is refused with what the agents may do and the fix",
		file: "plugins/tools/agent-tools.ts",
		find: 'if (editing === undefined) throw mayNot(codingTools, "edit", ref.granted);',
		replace: "if (editing === undefined) return { disabled: [] };",
		tests: ["plugins/tools/test/agent-tools.test.ts"],
	},
];

await mutate(MUTATIONS);
