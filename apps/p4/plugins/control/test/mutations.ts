// The mutation check (testing.md rule 12; `test/mutate.ts`) for the control plugin's rules on `pi.control.plugins`.
// Run by hand (through `heavy.sh test`), not by `npm test`:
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
];

await mutate(MUTATIONS);
