// The mutation check (testing.md rule 12; `test/mutate.ts`) for the prompt plugin's rules: the instructions kind's
// declaration, its server (the store, the first text, the value gone with the thing), its harness part's prompt
// section, its Settings form, and the starter instructions the coding plugin makes with a Coding and a project; the
// AGENTS.md files kind's declaration, its server (Pi's one thing, the switches), its make form, and its harness part's
// section (which files, by which switch, in which order, read how).
// Run by hand (through `heavy.sh test`; the page rule with `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`), not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/prompt/test/mutations.ts [--rule=<rule>...]

import { type Mutation, mutate } from "../../../test/mutate.ts";

const P = "plugins/prompt";
const C = "plugins/coding";
const SERVER = [`${P}/test/server.test.ts`];
const WORKER = [`${P}/test/worker.test.ts`];
const E2E = [`${P}/test/e2e.test.ts`];
const WEB = [`${P}/test/web.test.ts`];
const FILES_SERVER = [`${P}/test/agents-files-server.test.ts`];
const FILES = [`${P}/test/project-context.test.ts`];

/** The start of the instructions kind's Edit tick. */
const INSTRUCTIONS_EDIT = 'a text they can\'t see.\n\t\tedit: { label: messages.message("tickEdit"), ';

/** The start of the AGENTS.md files kind's Edit tick. */
const FILES_EDIT = 'switches they can\'t see.\n\t\tedit: { label: messages.message("tickEdit"), ';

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
		rule: "a Viewer reads instructions",
		file: `${P}/contract.ts`,
		find: 'read: { label: messages.message("tickRead"), gives: ["text"], atLeast: viewer },',
		replace: 'read: { label: messages.message("tickRead"), gives: ["text"], atLeast: editor },',
		tests: SERVER,
		fails: "things: nothing given here",
	},
	{
		rule: "Edit is a person's at Editor, not at Participant",
		file: `${P}/contract.ts`,
		find: `${INSTRUCTIONS_EDIT}gives: ["read", "set"], atLeast: { people: editor, agents: admin } },`,
		replace: `${INSTRUCTIONS_EDIT}gives: ["read", "set"], atLeast: { people: "participant", agents: admin } },`,
		tests: SERVER,
		fails: "a Participant reads only",
	},
	{
		rule: "an agent at Viewer reads instructions",
		file: `${P}/contract.ts`,
		find: 'read: { label: messages.message("tickRead"), gives: ["text"], atLeast: viewer },',
		replace:
			'read: { label: messages.message("tickRead"), gives: ["text"], atLeast: { people: viewer, agents: "participant" } },',
		tests: SERVER,
		fails: "things: nothing given here",
	},
	{
		rule: "a session's own agents (Editors of it) don't edit instructions: agents only at Admin",
		file: `${P}/contract.ts`,
		find: `${INSTRUCTIONS_EDIT}gives: ["read", "set"], atLeast: { people: editor, agents: admin } },`,
		replace: `${INSTRUCTIONS_EDIT}gives: ["read", "set"], atLeast: editor },`,
		tests: SERVER,
		fails: "own agents read only",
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
	// No rule for the editor keyed by its thing: every way to another thing's Settings face changes the history entry,
	// which closes the editor's sheet first (web.test.ts' "keeps Anna's draft to its own thing" pins the outcome).
	{
		rule: "a project comes with Project rules",
		file: `${C}/project.ts`,
		find: '\t\t\t\t\t{ kind: InstructionsKind, name: "Project rules", input: {}, fixed: false },\n',
		replace: "",
		tests: [`${C}/test/project.test.ts`],
		fails: "a new project comes with Project rules",
	},
	{
		rule: "a session's own agents (Editors of it) don't make AGENTS.md files: agents only at Admin",
		file: `${P}/contract.ts`,
		find: "make: { atLeast: { people: editor, agents: admin } },\n\toverride: true,\n\tstate: SWITCHES,",
		replace: "make: { atLeast: editor },\n\toverride: true,\n\tstate: SWITCHES,",
		tests: FILES_SERVER,
		fails: "own agents make AGENTS.md files only at Admin",
	},
	{
		rule: "Pi has one AGENTS.md files thing",
		file: `${P}/contract.ts`,
		find: '\tseed: { name: "AGENTS.md files", input: {} },\n',
		replace: "",
		tests: FILES_SERVER,
		fails: "eventually: [] did not pass",
	},
	{
		rule: "a nearer AGENTS.md files thing replaces Pi's",
		file: `${P}/contract.ts`,
		find: "\toverride: true,\n\tstate: SWITCHES,",
		replace: "\tstate: SWITCHES,",
		tests: WEB,
		fails: "an Override here starts from the switches above",
	},
	{
		rule: "the nearest AGENTS.md files thing held gives the section",
		file: "plugins/prompt/worker.ts",
		find: "projectContextSections(things.at(-1),",
		replace: "projectContextSections(things.at(0),",
		tests: FILES,
		fails: "the nearer one's switches alone",
	},
	{
		rule: "a Viewer reads AGENTS.md files",
		file: `${P}/contract.ts`,
		find: 'gives: ["serverGlobal", "machineGlobal", "workingFolder"],\n\t\t\tatLeast: viewer,',
		replace: 'gives: ["serverGlobal", "machineGlobal", "workingFolder"],\n\t\t\tatLeast: editor,',
		tests: FILES_SERVER,
		fails: "Read is a Viewer's",
	},
	{
		rule: "a session's own agents (Editors of it) don't change the switches: agents only at Admin",
		file: `${P}/contract.ts`,
		find: `${FILES_EDIT}gives: ["read", "set"], atLeast: { people: editor, agents: admin } },`,
		replace: `${FILES_EDIT}gives: ["read", "set"], atLeast: editor },`,
		tests: FILES_SERVER,
		fails: "own agents read only",
	},
	{
		rule: "Edit on AGENTS.md files is a person's at Editor, not at Participant",
		file: `${P}/contract.ts`,
		find: `${FILES_EDIT}gives: ["read", "set"], atLeast: { people: editor, agents: admin } },`,
		replace: `${FILES_EDIT}gives: ["read", "set"], atLeast: { people: "participant", agents: admin } },`,
		tests: FILES_SERVER,
		fails: "a Participant reads the switches only",
	},
	{
		rule: "an AGENTS.md files thing starts with the switches given when made",
		file: `${P}/server.ts`,
		find: "\t\t\tawait (await ctx.get(AgentsFilesStore, {})).set({ thing, switches: input }, ctx);\n",
		replace: "",
		tests: FILES_SERVER,
		fails: "a make's input sets the switches",
	},
	{
		rule: "deleting an AGENTS.md files thing deletes its switches",
		file: `${P}/server.ts`,
		find: "\t\t\tawait (await ctx.get(AgentsFilesStore, {})).clear({ thing }, ctx);\n",
		replace: "",
		tests: FILES_SERVER,
		fails: 'eventually: {"serverGlobal":true',
	},
	{
		rule: "a switch turned reaches everyone reading it",
		file: `${P}/server.ts`,
		find: "set: (switches, ctx) => store.set({ thing, switches }, ctx),",
		replace: "set: async () => null,",
		tests: FILES_SERVER,
		fails: "the agent's switch",
	},
	{
		rule: "turning one switch keeps the others",
		file: `${P}/agents-files-store.ts`,
		find: "if (given.serverGlobal !== undefined) draft.serverGlobal = given.serverGlobal;",
		replace: "draft.serverGlobal = given.serverGlobal ?? false;",
		tests: FILES_SERVER,
		fails: "another switch changed with the one turned",
	},
	{
		rule: "a switch already off stays off when another is turned",
		file: `${P}/agents-files-store.ts`,
		find: "if (given.machineGlobal !== undefined) draft.machineGlobal = given.machineGlobal;",
		replace: "draft.machineGlobal = given.machineGlobal ?? true;",
		tests: FILES_SERVER,
		fails: "the switch that was off came back on",
	},
	{
		rule: "the switches are saved to disk",
		file: `${P}/agents-files-store.ts`,
		find: "\tpersist: true,\n",
		replace: "",
		tests: FILES_SERVER,
		fails: "the switches are saved to disk",
	},
	{
		rule: "the server's global file follows its switch",
		file: `${P}/project-context.ts`,
		find: "switches.serverGlobal ? resolved(server, GLOBAL_FOLDER, context) : [],",
		replace: "resolved(server, GLOBAL_FOLDER, context),",
		tests: FILES,
		fails: "the server's global file follows its switch",
	},
	{
		rule: "the session machine's global file follows its switch",
		file: `${P}/project-context.ts`,
		find: "switches.machineGlobal && env !== undefined && env.id !== server.id ? resolved(",
		replace: "env !== undefined && env.id !== server.id ? resolved(",
		tests: FILES,
		fails: "the session machine's global file follows its switch",
	},
	{
		rule: "on This device the server's switch decides the global file alone",
		file: `${P}/project-context.ts`,
		find: "env !== undefined && env.id !== server.id ? resolved(",
		replace: "env !== undefined ? resolved(",
		tests: FILES,
		fails: "on This device the server's switch decides the global file alone",
	},
	{
		rule: "the working folder's files follow their switch",
		file: `${P}/project-context.ts`,
		find: "switches.workingFolder && env !== undefined ? walk(env, context) : [],",
		replace: "env !== undefined ? walk(env, context) : [],",
		tests: FILES,
		fails: "the working folder's files follow their switch",
	},
	{
		rule: "the same path on two machines is two files",
		file: `${P}/project-context.ts`,
		find: "const paths = seen.get(fs.id) ?? new Set<string>();\n\t\tif (paths.has(path.value)) return false;\n\t\tseen.set(fs.id,",
		replace:
			'const paths = seen.get("") ?? new Set<string>();\n\t\tif (paths.has(path.value)) return false;\n\t\tseen.set("",',
		tests: FILES,
		fails: "the same path on two machines is two files",
	},
	{
		rule: "a folder reached twice on one machine is read once",
		file: `${P}/project-context.ts`,
		find: "\t\tif (paths.has(path.value)) return false;\n",
		replace: "",
		tests: FILES,
		fails: "a folder reached twice is read once",
	},
	{
		rule: "a folder linked to another is read once",
		file: `${P}/project-context.ts`,
		find: "const real = await Promise.all(folders.map(({ fs, path }) => fs.canonicalPath(path, context)));",
		replace: "const real = await Promise.all(folders.map(({ fs, path }) => fs.absolutePath(path, context)));",
		tests: FILES,
		fails: "a linked folder is read once",
	},
	{
		rule: "a relative working folder is resolved once",
		file: `${P}/project-context.ts`,
		find: 'const [cwd] = await resolved(env, ".", context);',
		replace: "const [cwd] = await resolved(env, env.cwd, context);",
		tests: FILES,
		fails: "a relative working folder is resolved once",
	},
	{
		rule: "the AGENTS.md files reach the request in their own prompt section",
		file: `${P}/project-context.ts`,
		// biome-ignore lint/suspicious/noTemplateCurlyInString: the source text searched for, a template literal there.
		find: "key: `project_context_${index}`,",
		// biome-ignore lint/suspicious/noTemplateCurlyInString: the source text put in its place, a template literal there.
		replace: "key: `workspace_instructions_${index}`,",
		tests: E2E,
	},
	{
		rule: "a folder's AGENTS.override.md comes in place of its AGENTS.md",
		file: `${P}/project-context.ts`,
		find: 'const NAMES = ["AGENTS.override.md", "AGENTS.md"];',
		replace: 'const NAMES = ["AGENTS.md", "AGENTS.override.md"];',
		tests: FILES,
		fails: "a folder's AGENTS.override.md comes in place of its AGENTS.md",
	},
	{
		rule: "a name that isn't a file gives way to the next",
		file: `${P}/project-context.ts`,
		find: "\t\tif (!read.ok) continue;\n",
		replace: "\t\tif (!read.ok) return undefined;\n",
		tests: FILES,
		fails: "a name that isn't a file gives way to the next",
	},
	{
		rule: "the global AGENTS.md comes first",
		file: `${P}/project-context.ts`,
		find: "const found = await Promise.all(folders.map(",
		replace: "const found = await Promise.all(folders.toReversed().map(",
		tests: FILES,
		fails: "the global file comes first",
	},
	{
		rule: "the folders' files come from the top down to the working folder",
		file: `${P}/project-context.ts`,
		find: "if (!parent.ok || parent.value === folders[0]) return folders;",
		replace: "if (!parent.ok || parent.value === folders[0]) return folders.toReversed();",
		tests: FILES,
		fails: "the folders' files come from the top down",
	},
	{
		rule: "an empty AGENTS.md is left out",
		file: `${P}/project-context.ts`,
		find: 'file !== undefined && file.text !== ""',
		replace: "file !== undefined",
		tests: FILES,
		fails: "an empty file is left out",
	},
	{
		rule: "an empty AGENTS.override.md silences its folder's AGENTS.md",
		file: `${P}/project-context.ts`,
		find: "\t\tif (!read.ok) continue;\n",
		replace: '\t\tif (!read.ok || read.value === "") continue;\n',
		tests: FILES,
		fails: "an empty override leaves its folder without a file",
	},
	{
		rule: "a byte-order mark is dropped",
		file: `${P}/project-context.ts`,
		find: "text: read.value.startsWith(BOM) ? read.value.slice(1) : read.value",
		replace: "text: read.value",
		tests: FILES,
		fails: "a byte-order mark is dropped",
	},
	{
		rule: "a request stopped while the files are read gives no section",
		file: `${P}/project-context.ts`,
		find: "\t// A read that failed for the abort counted as no file: the section is not rendered from what was left.\n\tcontext.abortSignal?.throwIfAborted();\n",
		replace: "",
		tests: FILES,
		fails: "a request stopped while reading gives no section",
	},
	{
		rule: "a request with nothing changed sends no section again",
		file: `${P}/project-context.ts`,
		// biome-ignore lint/suspicious/noTemplateCurlyInString: the source text searched for, a template literal there.
		find: "return file === undefined ? NONE : `${HEADING}\\n\\n${file}`;",
		// biome-ignore lint/suspicious/noTemplateCurlyInString: the source text put in its place, a template literal there.
		replace: "return file === undefined ? NONE : `${HEADING}\\n\\n${file}${Math.random()}`;",
		tests: E2E,
		fails: "no new system message while the files stay as they are",
	},
	{
		rule: "an AGENTS.md files make form starts from the one it overrides",
		file: `${P}/agents-files-form.tsx`,
		find: "<FromThing {...props} thing={overrides} />",
		replace: "<MakeForm {...props} start={ALL_ON} />",
		tests: WEB,
		fails: "an Override here starts from the switches above",
	},
	{
		rule: "ERNDL-1417: a load reads nothing while nothing changed",
		file: "plugins/prompt/loads.ts",
		find: "if (watching && !this.#dirty && last !== undefined && sameSwitches(last.switches, switches)) return last.files;",
		replace: "",
		tests: ["plugins/prompt/test/loads.test.ts"],
		fails: "no file read on the second request",
	},
	{
		rule: "ERNDL-1592: a request without an environment gets no folder's file",
		file: "plugins/prompt/loads.ts",
		find: "if (env !== undefined) return this.#filesThrough(switches, env, context);",
		replace:
			"if (env !== undefined || this.#binding !== undefined) return this.#filesThrough(switches, env ?? this.#binding!.env, context);",
		tests: ["plugins/prompt/test/loads.test.ts"],
		fails: "no environment: not the folder's file",
	},
	{
		rule: "ERNDL-1592: a load lets the folder's watchers go when a request has no environment",
		file: "plugins/prompt/loads.ts",
		find: "await Promise.all(binding.into.watchers.splice(0).map((watcher) => watcher.stop(BACKGROUND_CONTEXT)));",
		replace: "",
		tests: ["plugins/prompt/test/loads.test.ts"],
		fails: "the folder's watcher stopped",
	},
	{
		rule: "ERNDL-1417: closing the loads stops their watchers",
		file: "plugins/prompt/loads.ts",
		find: "await Promise.all(loads.map((load) => load.close()));",
		replace: "",
		tests: ["plugins/prompt/test/loads.test.ts"],
		fails: "no watcher left",
	},
	{
		rule: "ERNDL-1417: the AGENTS.md sections stay where no file applies",
		file: "plugins/prompt/project-context.ts",
		find: "if (index === 0) return file === undefined ? NONE :",
		replace: "if (index === 0) return file === undefined ? undefined :",
		tests: ["plugins/prompt/test/e2e.test.ts"],
		fails: "no section removed",
	},
	{
		rule: "ERNDL-1417: the instructions section stays with none",
		file: "plugins/prompt/worker.ts",
		find: "texts.length === 0 ? NO_INSTRUCTIONS :",
		replace: "texts.length === 0 ? undefined :",
		tests: ["plugins/prompt/test/worker.test.ts"],
		fails: "No project specific instructions here.",
	},
];

await mutate(MUTATIONS);
