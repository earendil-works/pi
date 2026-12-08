// The mutation check (testing.md rule 12; `test/mutate.ts`) for the environments plugin's rules: the machine interface
// and This device, the machine rule, the machine picker's projection, the worker's environments and part, `Location`'s
// full path, the keeper of machine connections and This device's modes. Its daemon cases need `P4_PI_ENV_DAEMONS` (a
// copy has no cargo build).
// Run by hand (through `heavy.sh test`), not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/environments/test/mutations.ts

import { type Mutation, mutate } from "../../../test/mutate.ts";

const E = "plugins/environments";
const CONTRACT = [`${E}/test/contract.test.ts`];
const SERVER = [`${E}/test/server.test.ts`];
const RULE = [`${E}/test/contract.server.test.ts`];
const MACHINES = [`${E}/test/machines.test.ts`];
const WORKER = [`${E}/test/worker.test.ts`];
const KEEPER = [`${E}/test/keeper.test.ts`];
const LOCAL_MODE = [`${E}/test/local-mode.test.ts`];
const THIS_DEVICE = [`${E}/test/this-device.test.ts`];
const LOCATION = ["plugins/harness/test/contract.test.ts"];

/** The mutations, one per rule. */
const MUTATIONS: readonly Mutation[] = [
	{
		rule: "a machine's people use it from Participant",
		file: `${E}/contract.ts`,
		find: 'use: { label: messages.message("tickUse"), for: "people", gives: ["read"], atLeast: participant },',
		replace: 'use: { label: messages.message("tickUse"), for: "people", gives: ["read"], atLeast: viewer },',
		tests: CONTRACT,
	},
	{
		rule: "a Viewer sees a machine but may not use it",
		file: `${E}/contract.ts`,
		find: 'use: { label: messages.message("tickUse"), for: "people", gives: ["read"], atLeast: participant },',
		replace: 'use: { label: messages.message("tickUse"), for: "people", gives: ["read"], atLeast: viewer },',
		tests: SERVER,
		fails: "Read only for a Viewer",
	},
	{
		rule: "This device is made only by its plugin",
		file: `${E}/contract.ts`,
		find: '\tseed: { name: "This device", input: {} },\n\tinput: obj({}),',
		replace: '\tseed: { name: "This device", input: {} },\n\tmake: { atLeast: "editor" },\n\tinput: obj({}),',
		tests: SERVER,
		fails: "This device never",
	},
	{
		rule: "a machine's status is the keeper's (This device ready while served)",
		file: `${E}/contract.server.ts`,
		find: "([keep]) => keep.status(machine)",
		replace: '() => "unavailable" as const',
		tests: SERVER,
		fails: "its status while served",
	},
	{
		rule: "the keeper keeps one connection per machine for every caller",
		file: `${E}/keeper.ts`,
		find: "if (entry === undefined) return this.#connect(machine, connector, context);",
		replace: "return this.#connect(machine, connector, context);",
		tests: KEEPER,
		fails: "a single connect for every caller",
	},
	{
		rule: "a failed connect is not kept: the next reach tries again",
		file: `${E}/keeper.ts`,
		find: "// A failed connect is not kept: the next reach tries again.\n\t\t\t\tthis.#entries.delete(machine);",
		replace: "// A failed connect is not kept: the next reach tries again.",
		tests: KEEPER,
		fails: "the reach after a failed connect",
	},
	{
		rule: "a machine is unavailable after a failed connect",
		file: `${E}/keeper.ts`,
		find: 'this.#setStatus(machine, "unavailable");',
		replace: "",
		tests: KEEPER,
		fails: "after a failed connect",
	},
	{
		rule: "a dropped connection is closed, also one still connecting when it was dropped",
		file: `${E}/keeper.ts`,
		find: "void entry.connection.then(closeConnection, () => {});",
		replace: "void entry;",
		tests: KEEPER,
		fails: "closed once when it resolved",
	},
	{
		rule: "machineGone forgets the machine's status",
		file: `${E}/keeper.ts`,
		find: "statuses.delete(machine);\n\t\tthis.#statuses = statuses;\n\t\tthis.#publish();\n\t}\n\n\t/** The keeper's end",
		replace: "this.#statuses = statuses;\n\t\tthis.#publish();\n\t}\n\n\t/** The keeper's end",
		tests: KEEPER,
		fails: "forgotten: as before any connect",
	},
	{
		rule: "the flag without a daemon refuses the start",
		file: `${E}/local-mode.ts`,
		find: 'if (daemon === undefined) throw new Error(NO_DAEMON);\n\t\treturn { kind: "pi-env", daemon };',
		replace: 'return { kind: "pi-env", daemon: daemon ?? "" };',
		tests: LOCAL_MODE,
		fails: "the flag without a daemon throws",
	},
	{
		rule: "This device is wholly the daemon under the flag, on the server and the worker",
		file: `${E}/local-mode.ts`,
		find: "new classes.RemoteExecutionEnv({ connection, id: THIS_DEVICE_FILES, cwd })",
		replace: "new classes.LocalExecutionEnv({ cwd, connection })",
		tests: [...THIS_DEVICE, ...WORKER],
		fails: "the remote path",
	},
	{
		rule: "This device's listing mode is Node with the daemon's listFiles, on the worker",
		file: `${E}/local-mode.ts`,
		find: "new classes.LocalExecutionEnv({ cwd, connection })",
		replace: "new classes.NodeExecutionEnv({ cwd })",
		tests: WORKER,
		fails: "Node with the daemon's listing on the worker",
	},
	{
		rule: "the keeper drops a connection whose connector was replaced, at each composition in order",
		file: `${E}/keeper.ts`,
		find: 'if (call.kind === "value") this.#connectorsChanged(call.value);',
		replace: "void call;",
		tests: KEEPER,
		fails: "a new connection after the replacement",
	},
	{
		rule: "the keeper's end closes every connection",
		file: `${E}/keeper.ts`,
		find: "for (const machine of [...this.#entries.keys()]) this.drop(machine);",
		replace: "",
		tests: KEEPER,
		fails: "each closed once at the server's close",
	},
	{
		rule: "a drop refuses the callers waiting on its connect at once",
		file: `${E}/keeper.ts`,
		find: "settle(entry, (waiter) => waiter.reject(dropped(machine)));",
		replace: "",
		tests: KEEPER,
		fails: "the refusal at the drop",
	},
	{
		rule: "a caller's cancel ends its own wait",
		file: `${E}/keeper.ts`,
		find: 'signal?.addEventListener("abort", leave, { once: true });',
		replace: "",
		tests: KEEPER,
		fails: "the cancelled caller's refusal",
	},
	{
		rule: "a cancelled caller keeps nothing waiting on the connect",
		file: `${E}/keeper.ts`,
		find: "entry.waiters.delete(waiter);",
		replace: "",
		tests: KEEPER,
		fails: "the cancelled caller is let go before the connect ends",
	},
	{
		rule: "a connector that throws at once fails as one that rejects",
		file: `${E}/keeper.ts`,
		find: "(async () => connector.connect(machine, BACKGROUND_CONTEXT))()",
		replace: "connector.connect(machine, BACKGROUND_CONTEXT)",
		tests: KEEPER,
		fails: "unavailable after a connector threw",
	},
	{
		rule: "a second contribution to MachineConnections is reported",
		file: `${E}/keeper.ts`,
		find: "if (more.length > 0) {",
		replace: "if (more.length < 0) {",
		tests: KEEPER,
		fails: "the second contribution reported",
	},
	{
		rule: "the keeper keeps a connect and its first caller before the connector runs",
		file: `${E}/keeper.ts`,
		find: "this.#entries.set(machine, entry);\n\t\tconst waiting = waitFor(entry, context);\n\t\tresolve((async () => connector.connect(machine, BACKGROUND_CONTEXT))());",
		replace:
			"const started = (async () => connector.connect(machine, BACKGROUND_CONTEXT))();\n\t\tthis.#entries.set(machine, entry);\n\t\tconst waiting = waitFor(entry, context);\n\t\tresolve(started);",
		tests: KEEPER,
		fails: "the first reach is refused",
	},
	{
		rule: "the worker's daemon connection closes with This device's entry",
		file: `${E}/worker.ts`,
		find: "(opened) => opened.close(),",
		replace: "() => {},",
		tests: WORKER,
		fails: "the worker's daemon connection is closed",
	},
	{
		rule: "the worker's folders share one daemon connection",
		file: `${E}/local-mode.ts`,
		find: "at: (cwd) => new classes.RemoteExecutionEnv({ connection, id: THIS_DEVICE_FILES, cwd }),",
		replace:
			"at: (cwd) =>\n\t\t\t\t\tnew classes.RemoteExecutionEnv({ connection: new classes.Connection({ command: [mode.daemon] }), id: THIS_DEVICE_FILES, cwd }),",
		tests: WORKER,
		fails: "one daemon for both folders",
	},
	{
		rule: "This device has no listFiles without a daemon, on the server",
		file: `${E}/local-mode.ts`,
		find: "at: (cwd) => new classes.NodeExecutionEnv({ cwd }),",
		replace:
			'at: (cwd) => new classes.LocalExecutionEnv({ cwd, connection: new classes.Connection({ command: ["pi-env"] }) }),',
		tests: THIS_DEVICE,
		fails: "no listFiles without a daemon",
	},
	{
		rule: "This device has no listFiles without a daemon, on the worker",
		file: `${E}/local-mode.ts`,
		find: "at: (cwd) => new classes.NodeExecutionEnv({ cwd }),",
		replace:
			'at: (cwd) => new classes.LocalExecutionEnv({ cwd, connection: new classes.Connection({ command: ["pi-env"] }) }),',
		tests: WORKER,
		fails: "no listFiles on the worker without a daemon",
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
		find: "idOf(MachineV1, { thing: thing as ThingId, kind, implements: face })",
		replace: "(thing as MachineId)",
		tests: MACHINES,
	},
	{
		rule: "a row's usable is the machine rule's answer",
		file: `${E}/machines.ts`,
		find: "const usable = machineAvailable(caller, answer);",
		replace: "const usable = true;",
		tests: MACHINES,
	},
	{
		rule: "useMachines answers the machines by name (in a browser)",
		file: `${E}/contract.web.ts`,
		find: "[...machines].sort(compareNames)",
		replace: "machines",
		tests: [`${E}/test/web.test.ts`],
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
		find: ".sort((a, b) => (a.machine < b.machine ? -1 : a.machine > b.machine ? 1 : 0))",
		replace: "",
		tests: MACHINES,
		fails: "the machines by id",
	},
	{
		rule: "the picker admits only a caller present in the workspace",
		file: `${E}/machines.ts`,
		find: "(Object.hasOwn(answers, workspace) ? PRESENT : NOT_HERE)",
		replace: "PRESENT",
		tests: MACHINES,
	},
	{
		rule: "the picker's admission needs a row of the answers, not an inherited property",
		file: `${E}/machines.ts`,
		find: "(Object.hasOwn(answers, workspace) ? PRESENT : NOT_HERE)",
		replace: "(answers[workspace] === undefined ? NOT_HERE : PRESENT)",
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
		rule: "nothing held gives no environment, only the prompt",
		file: `${E}/worker.ts`,
		find: "if (things.length === 0) return { prompt };",
		replace: "",
		tests: WORKER,
	},
	{
		rule: "with no environment the prompt says no machine is available",
		file: `${E}/worker.ts`,
		find: "if (env === undefined) return NO_MACHINE;",
		replace: "if (env === undefined) return undefined;",
		tests: WORKER,
	},
	{
		rule: "the prompt names the machine of the request's own environment",
		file: `${E}/worker.ts`,
		find: "given.set(env, held.ref.name.value);",
		replace: "given.set(env, things[0]!.ref.name.value);",
		tests: WORKER,
	},
	{
		rule: "the prompt says nothing for another part's environment",
		file: `${E}/worker.ts`,
		find: "return machine === undefined ? undefined : `Tools",
		replace: "return `Tools",
		tests: WORKER,
	},
	{
		rule: "the reference's current Work decides at the call",
		file: `${E}/worker.ts`,
		find: 'held.ref.state.value.kind !== "live" || !held.ref.granted.has("work")',
		replace: "false",
		tests: WORKER,
	},
	{
		rule: "This device registers on the worker",
		file: `${E}/worker.ts`,
		find: "\tthingHarness(self, ThisDevice);\n",
		replace: "",
		tests: WORKER,
		fails: "This device registered on the worker",
	},
	{
		rule: "a kind's environment contributed twice keeps the first and is reported",
		file: `${E}/worker.ts`,
		find: "continue;\n\t\t\t}\n\t\t\towners.set(entry.kind, plugin);",
		replace: "}\n\t\t\towners.set(entry.kind, plugin);",
		tests: WORKER,
	},
	{
		rule: "a location's folder is a full path",
		file: "src/api/v1/ids.ts",
		find: 'str<FolderPath>({ min: 1, max: 4096, pattern: "^/" })',
		replace: "str<FolderPath>({ min: 1, max: 4096 })",
		tests: LOCATION,
	},
];

await mutate(MUTATIONS);
