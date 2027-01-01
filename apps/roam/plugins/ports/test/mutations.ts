// The mutation check (testing.md rule 12; `test/mutate.ts`) for the ports plugin's rules: people's forwards are an
// owner's; a machine's forwards show only to whom the machine rule lets see it, and stop with their role; a kind
// carrying no forwards refuses an open; a session's Settings lists only its agents' forwards of a
// machine from above, and every one of a machine living there.
// Run by hand, not by `npm test`:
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
		fails: "only an owner opens",
	},
	{
		rule: "a machine's forwards show only to whom the machine rule lets see it",
		file: `${P}/forwards-on.ts`,
		find: 'if (seen === undefined || rules.decideIn({ given, machine, caller }).kind === "none") return NOT_LET_IN;',
		replace: "if (seen === undefined) return last ?? NOT_LET_IN;",
		tests: SERVER,
		fails: "the viewer denied",
	},
	{
		rule: "a machine kind without a carrier refuses an open",
		file: `${P}/machine-carrier.ts`,
		find: "if (carrier === undefined) {",
		replace: "if (carrier === undefined && false) {",
		tests: SERVER,
		fails: "no carrier, no open",
	},
	{
		rule: "a session's Settings lists only what its agents opened",
		file: `${P}/machine-forwards-part.tsx`,
		find: "const rows = only === null ? listed.rows : listed.rows.filter((row) => openedBy(row.opened, only));",
		replace: "const rows = listed.rows;",
		tests: WEB,
		fails: "another's forward isn't listed",
	},
	{
		rule: "a machine living in a session lists every forward there",
		file: `${P}/machine-forwards-part.tsx`,
		find: "const only = readOnly ? session : null;",
		replace: "const only = session;",
		tests: [`${P}/test/machine-forwards-part.test.tsx`],
		fails: "a person's forward is listed too",
	},
];

await mutate(MUTATIONS);
