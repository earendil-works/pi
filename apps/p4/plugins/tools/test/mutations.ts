// The mutation check (testing.md rule 12; `test/mutate.ts`) for the tools plugin's rules (ERNDL-1268, ERNDL-1503):
// the coding tools kind's declaration, its server, its harness part, its Settings part and its make step; a written
// file's result named as the file (browser: `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`), only for a write that is
// done; a script's write named by its tool's subject, a read by its arguments.
// Run by hand, not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/tools/test/mutations.ts

import { type Mutation, mutate } from "../../../test/mutate.ts";

const T = "plugins/tools";
const CONTRACT = [`${T}/test/contract.test.ts`];
const SERVER = [`${T}/test/server.test.ts`];
const WORKER = [`${T}/test/worker.test.ts`];
const E2E = [`${T}/test/e2e.test.ts`];
// The switches' rules on page stand-ins (ERNDL-1768: `web.stand-ins.test.tsx`; one run each of the stored switch and the makes
// stays in `web.test.ts`).
const WEB_STAND_INS = [`${T}/test/web.stand-ins.test.tsx`];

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
		find: 'gives: ["read", "switchTool"],\n\t\t\tatLeast: { people: editor, agents: admin },',
		replace: 'gives: ["read", "switchTool"],\n\t\t\tatLeast: editor,',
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
		find: "put(tx, codingTools, await storedIn(tx, codingTools), inKindOrder(disabled));",
		replace: "put(tx, codingTools, await storedIn(tx, codingTools), disabled);",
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
		find: "const edit = readOnly ? undefined : held.can.edit;",
		replace: "const edit = held.can.edit;",
		tests: WEB_STAND_INS,
		fails: "read only, off: none",
	},
	{
		rule: "a switch flipped in Settings switches its tool",
		file: `${T}/switches.tsx`,
		find: "edit.switchTool({ tool, on }, ctx)",
		replace: "edit.switchTool({ tool, on: !on }, ctx)",
		tests: WEB_STAND_INS,
		fails: "bash switched off by its switch alone",
	},
	{
		rule: "ERNDL-1547: a Settings switch flips only its own tool: another person's flip of another one meanwhile stays",
		file: `${T}/switches.tsx`,
		find: "edit.switchTool({ tool, on }, ctx)",
		// Every switch written from the page's copy: a whole list, as a whole-value setter would.
		replace:
			"Promise.all(CODING_TOOLS.map((name) => edit.switchTool({ tool: name, on: !switched(off, tool, on).includes(name) }, ctx)))",
		tests: WEB_STAND_INS,
		fails: "both flips kept",
	},
	{
		rule: "the make step hands on the switches it was given",
		file: `${T}/switches.tsx`,
		find: 'useMakeState(onState, () => ({ kind: "ready", input: { disabled: [...off] } }), [off]);',
		replace: 'useMakeState(onState, () => ({ kind: "ready", input: { disabled: [] } }), [off]);',
		tests: WEB_STAND_INS,
		fails: "made with Pi's bash off and write off",
	},
	{
		rule: "Override here's make form starts from the switches of the thing it overrides",
		file: `${T}/switches.tsx`,
		find: "<FromThing {...props} thing={overrides} />",
		replace: "<MakeForm {...props} start={ALL_ON} />",
		tests: WEB_STAND_INS,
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
		rule: "ERNDL-1547: each answer of the harness's give says where a coding tools make applies",
		file: "plugins/tools/agent-tools.ts",
		find: '"not-last": "overridden",',
		replace: '"not-last": "in-effect",',
		tests: ["plugins/tools/test/agent-tools.test.ts"],
	},
	{
		rule: "ERNDL-1547: a coding tools switch flips only its own tool, in the store's commit",
		file: "plugins/tools/agent-tools.ts",
		find: '(await getThingWith(CodingToolsKind, codingTools, "edit", ctx)).switchTool({ tool, on }, ctx),',
		replace:
			'(async (edit) => { const off = on ? edit.disabled.value.filter((name) => name !== tool) : [...edit.disabled.value, tool]; for (const name of ["read", "write", "edit", "bash"] as const) await edit.switchTool({ tool: name, on: !off.includes(name) }, ctx); return off; })(await getThingWith(CodingToolsKind, codingTools, "edit", ctx)),',
		tests: ["plugins/tools/test/agent-tools.test.ts"],
	},
	{
		rule: "ERNDL-1547: switchTool flips one switch of the row as stored in its commit",
		file: `${T}/server.ts`,
		find: "const off = await storedIn(tx, codingTools);",
		replace: "const off: CodingTool[] = [];",
		tests: SERVER,
	},
	{
		rule: "ERNDL-1547: a coding tools make starts from those in effect where it is made",
		file: "plugins/tools/agent-tools.ts",
		find: 'const from = withTicks(nearest, "read")?.disabled.value ?? [];',
		replace: "const from: never[] = [];",
		tests: ["plugins/tools/test/agent-tools.test.ts"],
	},
	{
		rule: "ERNDL-1547: a coding tools make whose session's path denies fails before anything is written",
		file: "plugins/tools/agent-tools.ts",
		find: 'if (located.value.kind !== "ready") throw noPlace(session);\n\t\t\t\tconst onPath = located.value.path.some(',
		replace: 'const onPath = located.value.kind === "ready" && located.value.path.some(',
		tests: ["plugins/tools/test/agent-tools.test.ts"],
	},
	{
		rule: "a script's command is named by the exit code mode kept of it",
		file: `${T}/coding-words.ts`,
		find: ' ??\n\t\t\tKEPT_EXIT.exec(keptError(call) ?? "")?.[1];',
		replace: ";",
		tests: [`${T}/test/coding-words.test.ts`],
		fails: "the kept exit names the code",
	},
	{
		rule: "only a failed call without diagnostics carries a kept error",
		file: `${T}/coding-words.ts`,
		find: 'callFailed(call.status) && call.diagnostics.length === 0 && call.output !== ""',
		replace: 'call.output !== ""',
		tests: [`${T}/test/coding-words.test.ts`],
		fails: "a command's own text is never an exit",
	},
	{
		rule: "a diff's context line is colored as the new side has it",
		file: `${T}/diff-lines.tsx`,
		find: "if (line.new !== undefined) return added.lines[line.new - added.from];",
		replace:
			"if (line.old !== undefined) return old.lines[line.old - old.from];\n\tif (line.new !== undefined) return added.lines[line.new - added.from];",
		tests: [`${T}/test/code-block.test.tsx`],
		fails: "a context line reads as the new side has it",
	},
	{
		rule: "a written file's chip is named as the tools write it, a leading `@` kept",
		file: `${T}/coding-cards.tsx`,
		find: '<PathChip path={targetOf(call) ?? ""} />',
		replace: '<PathChip label={(targetOf(call) ?? "").replace(/^@/, "")} path={targetOf(call) ?? ""} />',
		// The result after the answer, with the files plugin's chip and File pane, in a browser.
		tests: ["plugins/files/test/pane.test.ts"],
		fails: "@@会議",
	},
	{
		rule: "a settled script's write is named by its subject, over its arguments",
		file: `${T}/coding-words.ts`,
		find: 'const path = call.subject === undefined ? stringArg(call, "path") : call.subject?.path;',
		replace: 'const path = stringArg(call, "path") ?? call.subject?.path;',
		tests: [`${T}/test/coding-words.test.ts`],
		fails: "the subject over the request",
	},
	{
		rule: "a write listed without a subject names no file",
		file: `${T}/coding-words.ts`,
		find: 'const path = call.subject === undefined ? stringArg(call, "path") : call.subject?.path;',
		replace: 'const path = call.subject?.path ?? stringArg(call, "path");',
		tests: [`${T}/test/coding-words.test.ts`],
		fails: "listed without a subject: no file",
	},
	{
		rule: "a read is named by its arguments, never a subject",
		file: `${T}/coding-words.ts`,
		find: 'describe: (call) => fileLabel(readPath(call), "read", "cardRead"),',
		replace: 'describe: (call) => fileLabel(targetOf(call), "read", "cardRead"),',
		tests: [`${T}/test/coding-words.test.ts`],
		fails: "a read by its arguments",
	},
	{
		rule: "the write card's result only for a write that is done",
		file: `${T}/coding-cards.tsx`,
		find: 'hasResult: (call) => (call.status === "done" && targetOf(call) !== undefined ? "after" : false),',
		replace: 'hasResult: (call) => (targetOf(call) !== undefined ? "after" : false),',
		tests: [`${T}/test/file-result.test.tsx`],
		fails: "a result only when done",
	},
];

await mutate(MUTATIONS);
