// The mutation check (testing.md rule 12; `test/mutate.ts`) for the ports plugin's rules: people's forwards are an
// owner's; a machine's forwards show only to a reader with Read who sees the machine, and stop with their role; a kind
// carrying no forwards refuses an open; a session's Settings lists only its agents' forwards.
// Run by hand (through `heavy.sh test`), not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/ports/test/mutations.ts

import { type Mutation, mutate } from "../../../test/mutate.ts";

const P = "plugins/ports";
const SERVER = [`${P}/test/server.test.ts`];
const WEB = [`${P}/test/web.test.ts`];

/** The mutations, one per rule. */
const MUTATIONS: readonly Mutation[] = [
	{
		rule: "people open, change and close forwards only as an owner",
		file: `${P}/owner.ts`,
		find: "if (access.owner.value) return caller.person;",
		replace: "return caller.person;",
		tests: SERVER,
		fails: "refuses an Admin who is no owner",
	},
	{
		rule: "a machine's forwards show only to a reader with Read",
		file: `${P}/forwards-on.ts`,
		find: "if (!reads || seen === undefined || seen.implements !== MachineV1.name) return NOT_LET_IN;",
		replace: "if (seen === undefined) return NOT_LET_IN;",
		tests: SERVER,
		fails: "the viewer denied",
	},
	{
		rule: "a machine kind without a carrier refuses an open",
		file: `${P}/machine-carrier.ts`,
		find: "if (carrier === undefined) {",
		replace: "if (carrier === undefined && false) {",
		tests: SERVER,
		fails: "are none on a machine whose kind carries none",
	},
	{
		rule: "a session's Settings lists only what its agents opened",
		file: `${P}/forwards-settings.tsx`,
		find: "const rows = session === null ? state.forwards : state.forwards.filter((row) => openedBy(row.opened, session));",
		replace: "const rows = state.forwards;",
		tests: WEB,
		fails: "another's forward isn't listed",
	},
];

await mutate(MUTATIONS);
