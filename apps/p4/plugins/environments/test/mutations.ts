// The mutation check (testing.md rule 9; `test/mutate.ts`) for the environments plugin's rules ([ERNDL-1261 p4:
// environments reimplemented](https://linear.app/earendil/issue/ERNDL-1261)): the machine interface and This device,
// the machine rule, the machine picker's projection, the worker's environments and part, and `Location`'s full path.
// Run by hand (through `heavy.sh test`), not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/environments/test/mutations.ts

import { type Mutation, mutate } from "../../../test/mutate.ts";

const E = "plugins/environments";
const CONTRACT = [`${E}/test/contract.test.ts`];
const SERVER = [`${E}/test/server.test.ts`];
const RULE = [`${E}/test/contract.server.test.ts`];
const MACHINES = [`${E}/test/machines.test.ts`];
const WORKER = [`${E}/test/worker.test.ts`];
const LOCATION = ["plugins/harness/test/contract.test.ts"];

/** The mutations, one per rule. */
const MUTATIONS: readonly Mutation[] = [
	{
		rule: "a machine's people get Use by default",
		file: `${E}/contract.ts`,
		find: 'defaultTicks: { everyone: ["use"], agents: ["work"] },',
		replace: 'defaultTicks: { agents: ["work"] },',
		tests: CONTRACT,
	},
	{
		rule: "a share's guests get nothing on a machine",
		file: `${E}/contract.ts`,
		find: 'defaultTicks: { everyone: ["use"], agents: ["work"] },',
		replace: 'defaultTicks: { everyone: ["use"], agents: ["work"], guests: ["use"] },',
		tests: SERVER,
		fails: "no answer for a guest",
	},
	{
		rule: "This device is made only by its plugin",
		file: `${E}/contract.ts`,
		find: 'makers: "plugin",',
		replace: 'makers: "people",',
		tests: SERVER,
		fails: "offered: the box kind alone",
	},
	{
		rule: "This device is ready while served",
		file: `${E}/server.ts`,
		find: 'constant("ready" as const)',
		replace: 'constant("unavailable" as const)',
		tests: SERVER,
		fails: "its status while served",
	},
	{
		rule: "the machine rule asks Use of a person, not any answer",
		file: `${E}/contract.server.ts`,
		find: 'case "person":\n\t\t\treturn "use";',
		replace: 'case "person":\n\t\t\treturn "edit";',
		tests: RULE,
	},
	{
		rule: "the server always may use a machine",
		file: `${E}/contract.server.ts`,
		find: "return tick === undefined || answer?.ticks.includes(tick) === true;",
		replace: "return tick !== undefined && answer?.ticks.includes(tick) === true;",
		tests: RULE,
	},
	{
		rule: "a refusal says no Work to an agent let in otherwise",
		file: `${E}/contract.server.ts`,
		find: 'caller.kind === "agent" ? "noWork" : "noUse"',
		replace: '"noUse"',
		tests: RULE,
	},
	{
		rule: "the picker lists only things of a kind implementing the machine interface",
		file: `${E}/machines.ts`,
		find: ".filter(([, answer]) => answer.implements === MachineV1.name)",
		replace: "",
		tests: MACHINES,
	},
	{
		rule: "a row's usable is the machine rule's answer",
		file: `${E}/machines.ts`,
		find: "usable: machineAvailable(caller, answer),",
		replace: "usable: true,",
		tests: MACHINES,
	},
	{
		rule: "a row's agentsWork is the Agents party's answer there",
		file: `${E}/machines.ts`,
		find: 'return answer?.ticks.includes("work") === true;',
		replace: "return true;",
		tests: MACHINES,
	},
	{
		rule: "the picker's rows are in id order",
		file: `${E}/machines.ts`,
		find: ".sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))",
		replace: "",
		tests: MACHINES,
		fails: "the machines by id",
	},
	{
		rule: "the picker admits only a caller present in the workspace",
		file: `${E}/machines.ts`,
		find: "(answers[workspace] === undefined ? NOT_HERE : PRESENT)",
		replace: "PRESENT",
		tests: MACHINES,
	},
	{
		rule: "the part gives an environment only on a machine held with Work",
		file: `${E}/worker.ts`,
		find: 'held.thing === machine && held.granted.has("work") && envs.value.has(held.kind)',
		replace: "held.thing === machine && envs.value.has(held.kind)",
		tests: WORKER,
	},
	{
		rule: "the part gives no environment for a kind with no entry on the worker",
		file: `${E}/worker.ts`,
		find: 'held.thing === machine && held.granted.has("work") && envs.value.has(held.kind)',
		replace: 'held.thing === machine && held.granted.has("work")',
		tests: WORKER,
	},
	{
		rule: "nothing held gives nothing",
		file: `${E}/worker.ts`,
		find: "if (things.length === 0) return {};",
		replace: "",
		tests: WORKER,
	},
	{
		rule: "the prompt names the conversation's machine, not the first held",
		file: `${E}/worker.ts`,
		find: "const held = location === undefined ? undefined : working(location.machine);",
		replace: "const held = things[0];",
		tests: WORKER,
	},
	{
		rule: "a kind's environment contributed twice keeps the first and is reported",
		file: `${E}/worker.ts`,
		find: 'report({ message: `the environment of "${entry.kind}" is contributed twice`, plugins: [owner, plugin] });\n\t\t\t\tcontinue;',
		replace: "",
		tests: WORKER,
	},
	{
		rule: "a location's folder is a full path",
		file: "plugins/harness/contract.ts",
		find: 'folder: str({ min: 1, max: 4096, pattern: "^/" })',
		replace: "folder: str({ min: 1, max: 4096 })",
		tests: LOCATION,
	},
];

await mutate(MUTATIONS);
