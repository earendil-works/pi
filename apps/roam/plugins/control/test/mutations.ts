// The mutation check (testing.md rule 12; `test/mutate.ts`) for the control plugin's rules on `pi.control.plugins` and
// the agents' apply and restart. Run by hand (the browser cases with `PI_ROAM_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`), not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/control/test/mutations.ts [--rule=<rule>...]

import { type Mutation, mutate } from "../../../test/mutate.ts";

const C = "plugins/control";

/** The mutations, one per rule the design names. */
const MUTATIONS: readonly Mutation[] = [
	{
		rule: "the chip: a failing plugin comes first",
		file: `plugins/control/plugin-states.ts`,
		find: 'if (failed > 0) return { kind: "failed", count: failed };',
		replace: "",
		tests: [`plugins/control/test/plugin-states.test.ts`],
		fails: "the failure first",
	},
	{
		rule: "a refused folder some kind still runs is refused but still running",
		file: `${C}/plugin-states.ts`,
		find: 'kind: lookups.recorded.has(runKey(row.plugin, row.root, row.dir)) ? "refused_running" : "refused",',
		replace: 'kind: "refused",',
		tests: [`${C}/test/plugin-states.test.ts`],
		fails: "a kind still records the refused folder: refused_running",
	},
	{
		rule: "a shadowed folder never borrows the state of its winner of the same Chord name",
		file: `${C}/plugin-states.ts`,
		find: 'return { kind: "shadowed", by: row.verdict.by };',
		replace: "return stateIn(row.plugin, lookups);",
		tests: [`${C}/test/plugin-states.test.ts`],
		fails: "a shadowed folder's own state",
	},
	{
		rule: "one plugin's details, texts and topics are read only for a listed row",
		file: `${C}/plugins-object.ts`,
		find: 'if (location === undefined) throw invalid("args", NO_ROW);',
		replace: "",
		tests: [`${C}/test/plugins-object.test.ts`],
		fails: "an unknown row refused",
	},
	{
		rule: "a topic the plugin doesn't list is refused",
		file: `${C}/plugins-object.ts`,
		find: 'if (file.kind === "topic" && !(await pluginTopicNames(location, ctx)).includes(file.topic))',
		replace: "if (false)",
		tests: [`${C}/test/plugins-object.test.ts`],
		fails: "a topic outside the listing: invalid",
	},
	{
		rule: "the chip: changed base files need a restart",
		file: `plugins/control/plugin-states.ts`,
		find: 'if (marks.base.length > 0 || marks.restart.length > 0 || policy.change.kind === "changed") return STATUS_RESTART;',
		replace: 'if (marks.restart.length > 0 || policy.change.kind === "changed") return STATUS_RESTART;',
		tests: [`plugins/control/test/plugin-states.test.ts`],
	},
	{
		rule: "the chip: a change of the device policy over plugins needs a restart",
		file: `plugins/control/plugin-states.ts`,
		find: 'if (marks.base.length > 0 || marks.restart.length > 0 || policy.change.kind === "changed") return STATUS_RESTART;',
		replace: "if (marks.base.length > 0 || marks.restart.length > 0) return STATUS_RESTART;",
		tests: [`plugins/control/test/plugin-states.test.ts`],
	},
	{
		rule: "the chip: a problem in the device policy over plugins comes before a restart needed",
		file: `plugins/control/plugin-states.ts`,
		find: 'if (policy.change.kind === "invalid") return STATUS_POLICY;',
		replace: "",
		tests: [`plugins/control/test/plugin-states.test.ts`],
	},
	{
		rule: "the chip: an install only a restart loads needs a restart",
		file: `plugins/control/plugin-states.ts`,
		find: 'if (marks.base.length > 0 || marks.restart.length > 0 || policy.change.kind === "changed") return STATUS_RESTART;',
		replace: 'if (marks.base.length > 0 || policy.change.kind === "changed") return STATUS_RESTART;',
		tests: [`plugins/control/test/plugin-states.test.ts`],
	},
	{
		rule: "an install only a restart loads is no change for Apply",
		file: `plugins/control/plugin-states.ts`,
		find: 'for (const plugin of marks.install) if (!restart.has(plugin)) folder(plugin, "install");',
		replace: 'for (const plugin of marks.install) folder(plugin, "install");',
		tests: [`plugins/control/test/plugin-states.test.ts`],
	},
	{
		rule: "the chip: a plugin changed and needing install counts once",
		file: `plugins/control/plugin-states.ts`,
		find: 'for (const plugin of marks.install) if (!restart.has(plugin)) folder(plugin, "install");',
		replace:
			'for (const plugin of marks.install) if (!restart.has(plugin)) changes.set("install:" + plugin, { kind: "plugin", plugin, name: null, why: ["install"] });',
		tests: [`plugins/control/test/plugin-states.test.ts`],
	},
	{
		rule: "a restart is refused where no supervisor would start the server again (the owner's and the agents')",
		file: `${C}/restart.ts`,
		find: "if (!runtime.supervised) throw",
		replace: "if (false) throw",
		// The agents' case unrefused waits for an end that never comes on the test server: the case times out rather
		// than failing its own assertion; the owner's fails its own.
		tests: [`${C}/test/plugins-object.test.ts`, `${C}/test/agent-tools.test.ts`],
	},
	{
		rule: "a restart is refused where the checkout would not start",
		file: `${C}/restart.ts`,
		find: 'if (check.kind !== "ready") {',
		replace: "if (false) {",
		tests: [`${C}/test/plugins-object.test.ts`],
	},
	{
		rule: "a restart restarts a supervised server",
		file: `${C}/restart.ts`,
		find: "setImmediate(() => runtime.restart());",
		replace: "",
		tests: [`${C}/test/plugins-object.test.ts`],
	},
	{
		rule: "the chip's status is the server's rule over the live marks and failures",
		file: `${C}/plugins-object.ts`,
		find: "pluginsStatus(failed, given, device, changes, updates),",
		replace: '({ kind: "none" as const }),',
		tests: [`${C}/test/plugins-object.test.ts`],
	},
	{
		rule: "supervised is the base's",
		file: `${C}/plugins-object.ts`,
		find: "supervised: constant(runtime.value.supervised),",
		replace: "supervised: constant(true),",
		tests: [`${C}/test/plugins-object.test.ts`],
	},
	{
		rule: "the agents apply and restart only while they hold Work on This device",
		file: `${C}/agent-plugins.ts`,
		find: "if (!(await PLUGIN_FACTS.agentsHoldWork(session, ctx)))",
		replace: "if (false && !(await PLUGIN_FACTS.agentsHoldWork(session, ctx)))",
		tests: [`${C}/test/agent-tools.test.ts`],
		fails: "no Work on This device: refused, saying so",
	},
	{
		rule: "an apply that failed somewhere is the agents' error result",
		file: `${C}/worker.ts`,
		find: "isError: recordFailed(applied.record),",
		replace: "isError: false,",
		tests: [`${C}/test/agent-tools.test.ts`],
		fails: "a failed apply is an error result, its record still the value",
	},
	{
		rule: "an apply that replaced the control plugin's object says its answer was lost, as no failure",
		file: `${C}/worker.ts`,
		find: 'if (isChordError(error, "released")) return undefined;',
		replace: "",
		tests: [`${C}/test/agent-apply-replaced.test.ts`],
		fails: "the answer lost, said as such",
	},
	{
		rule: "the agents' restart answers only after the restart, on the next worker (in a browser)",
		file: `${C}/worker.ts`,
		find: "await sleep(RESTART_WAIT_MS, context);",
		replace: "",
		tests: [`${C}/test/agent-e2e.test.ts`],
		// The broken call fails at once: the case asserts the tool's row settled failed, its teardown stops the Pi.
		fails: "the tool's call failed",
	},
	{
		rule: "a rerun of the agents' restart after the restart asks no second one (in a browser)",
		file: `${C}/worker.ts`,
		find: "if ((await api.memo(RESTART_FROM, now, context)) !== now)",
		replace: "if (false)",
		tests: [`${C}/test/agent-e2e.test.ts`],
		// Each rerun restarts the server again: the case fails on the third server, its teardown stops the Pi.
		fails: "the server restarted again",
	},
	{
		rule: "a test model provider's plain text answer stays a text, also one starting `call `",
		file: "src/api/v1/testing/faux-model-provider/contract.ts",
		find: 'export const CALL_PREFIX = "\\u0001call ";',
		replace: 'export const CALL_PREFIX = "call ";',
		tests: ["plugins/providers/test/testing.test.ts"],
		fails: "a plain text stays a text",
	},
	{
		rule: "ERNDL-1666: a plugin of an owed repository is pending",
		file: "plugins/control/plugin-states.ts",
		find: 'if (owed === "on" || published) return ON_PENDING;',
		replace: 'if (owed === "on") return ON_PENDING;',
		tests: ["test/plugin-changes.test.ts"],
		fails: "the owed repository's plugin pending",
	},
	{
		rule: "ERNDL-1666: a switch's answer says each switched plugin's state after it",
		file: "plugins/control/plugin-list.ts",
		find: "return holder === undefined ? [] : [{ plugin, state: holder.state.kind }];",
		replace: "return [];",
		tests: ["plugins/control/test/switches.test.ts"],
		fails: "each switched plugin's state after",
	},
	{
		rule: "ERNDL-1666: a switch's answer keeps a switched plugin whose folder is refused now, with that state",
		file: "plugins/control/plugin-list.ts",
		find: "return judged.find(({ row }) => row.plugin === winner.plugin && row.root === winner.root);",
		replace: 'return judged.find(({ row }) => row.verdict.kind === "chosen" && row.manifest?.name === name);',
		tests: ["plugins/control/test/switches.test.ts"],
		fails: "the switched plugin kept, refused",
	},
	{
		rule: "ERNDL-1666: Apply's count is what an apply would take over every row",
		file: "plugins/control/plugins-object.ts",
		find: "toApplyOf(rows.plugins, given, debts),",
		replace: "0,",
		tests: ["plugins/control/test/switches.test.ts"],
		fails: "one change to apply",
	},
];

await mutate(MUTATIONS);
