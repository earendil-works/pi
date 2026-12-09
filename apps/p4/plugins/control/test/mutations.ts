// The mutation check (testing.md rule 12; `test/mutate.ts`) for the control plugin's rules on `pi.control.plugins` and
// the agents' apply and restart. Run by hand (through `heavy.sh test`, the browser cases with `P4_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`), not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/control/test/mutations.ts [--rule=<rule>...]

import { type Mutation, mutate } from "../../../test/mutate.ts";

const C = "plugins/control";

/** The mutations, one per rule the design names. */
const MUTATIONS: readonly Mutation[] = [
	{
		rule: "restart() is refused where no supervisor would start the server again",
		file: `${C}/plugins-object.ts`,
		find: "if (!runtime.value.supervised)",
		replace: "if (false)",
		tests: [`${C}/test/plugins-object.test.ts`],
		fails: "a restart refused without a supervisor",
	},
	{
		rule: "restart() restarts a supervised server",
		file: `${C}/plugins-object.ts`,
		find: "setImmediate(() => runtime.value.restart());",
		replace: "",
		tests: [`${C}/test/plugins-object.test.ts`],
	},
	{
		rule: "version 1 is served: a page from before a restart binds",
		file: `${C}/plugins-object.ts`,
		find: "{ admit: admitOwner, accepts: { 1: {} } },",
		replace: "{ admit: admitOwner },",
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
		find: "if (answer === undefined || !machineAvailable(agents, answer))",
		replace: "if (false)",
		tests: [`${C}/test/agent-tools.test.ts`],
		fails: "no Work on This device: refused, saying so",
	},
	{
		rule: "the agents' restart is refused where no supervisor would start the server again",
		file: `${C}/agent-plugins.ts`,
		find: "if (!runtime.value.supervised)",
		replace: "if (false)",
		// Unrefused, the test server's restart stops nothing, so the call waits for an end that never comes: the case
		// times out rather than failing its own assertion.
		tests: [`${C}/test/agent-tools.test.ts`],
	},
	{
		rule: "the agents' restart answers only after the restart, on the next worker (in a browser)",
		file: `${C}/worker.ts`,
		find: "await awaitWithContext(waited.promise, context);",
		replace: "",
		tests: [`${C}/test/agent-e2e.test.ts`],
	},
	{
		rule: "a rerun of the agents' restart after the restart asks no second one (in a browser)",
		file: `${C}/worker.ts`,
		find: "if ((await api.memo(RESTART_FROM, now, context)) !== now) return true;",
		replace: "",
		tests: [`${C}/test/agent-e2e.test.ts`],
	},
];

await mutate(MUTATIONS);
