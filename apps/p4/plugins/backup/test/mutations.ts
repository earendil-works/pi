// The mutation check (testing.md rule 12; `test/mutate.ts`) for the backup plugin's rules of restoring a new Pi
// (`onboarding.ts`). Run by hand, not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/backup/test/mutations.ts [--rule=<rule>...]

import { type Mutation, mutate } from "../../../test/mutate.ts";

const B = "plugins/backup";

/** The mutations, one per rule the design names. */
const MUTATIONS: readonly Mutation[] = [
	{
		rule: "ERNDL-1160: a Pi is new while nobody but plugins made anything in it",
		file: `${B}/onboarding.ts`,
		find: "isNew: async (_args, ctx) => !(await things.madeByPersonOrAgent({}, ctx)),",
		replace: "isNew: async (_args, ctx) => await things.madeByPersonOrAgent({}, ctx),",
		tests: [`${B}/test/onboarding.test.ts`],
		fails: "a fresh Pi is new",
	},
	{
		rule: "ERNDL-1160: a restore is refused on a Pi that is not new",
		file: `${B}/onboarding.ts`,
		find: "if (await things.madeByPersonOrAgent({}, ctx)) {",
		replace: "if (false) {",
		tests: [`${B}/test/onboarding.test.ts`],
		fails: "Missing expected rejection",
	},
	{
		rule: "ERNDL-1160: a restore is refused while one is under way or staged",
		file: `${B}/onboarding.ts`,
		find: "if (restoring) {",
		replace: "if (false) {",
		tests: [`${B}/test/onboarding.test.ts`],
		fails: "Missing expected rejection",
	},
	{
		rule: "ERNDL-1160: a refused restore leaves the way open for the next",
		file: `${B}/onboarding.ts`,
		find: "\t\t\t\t\trestoring = false;\n",
		replace: "",
		tests: [`${B}/test/onboarding.test.ts`],
		fails: "a restore is under way or done",
	},
	{
		rule: "ERNDL-1160: a restore marks what it staged complete",
		file: `${B}/onboarding.ts`,
		find: "await completeStaged(dataDir);",
		replace: "",
		tests: [`${B}/test/onboarding.test.ts`],
		fails: "the staged Pi is marked complete",
	},
	{
		rule: "ERNDL-1160: a restore restarts the server once staged",
		file: `${B}/onboarding.ts`,
		find: "setTimeout(() => runtime.value.restart(), RESTART_AFTER_MS);",
		replace: "",
		tests: [`${B}/test/onboarding.test.ts`],
		fails: "eventually: 0 did not pass",
	},
];

await mutate(MUTATIONS);
