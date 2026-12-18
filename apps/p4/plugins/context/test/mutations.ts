// The mutation check (testing.md rule 12; `test/mutate.ts`) for the context tools' rules: handoff's.
// Run by hand, not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/context/test/mutations.ts

import { type Mutation, mutate } from "../../../test/mutate.ts";

const C = "plugins/context";
const HISTORY = ["plugins/context/test/history-tools.test.ts"];

/** The mutations, one per rule. */
const MUTATIONS: readonly Mutation[] = [
	{
		rule: "handoff: only the model can call it",
		file: `${C}/handoff.ts`,
		find: 'callers: ["model"],',
		replace: "",
		tests: HISTORY,
		fails: "handoff is never callable by tools",
	},
	{
		rule: "handoff: the run continues with only the handoff text in context",
		file: `${C}/handoff.ts`,
		find: "control: { handoff: text },",
		replace: "",
		tests: HISTORY,
		fails: "only the handoff text starts the next request",
	},
	{
		rule: "handoff: malformed arguments are not coerced into a note",
		file: `${C}/handoff.ts`,
		find: "if (checkValue(HandoffArgs, args) !== undefined)",
		replace: "if (false)",
		tests: HISTORY,
		fails: "malformed handoff arguments are rejected without coercion",
	},
];

await mutate(MUTATIONS);
