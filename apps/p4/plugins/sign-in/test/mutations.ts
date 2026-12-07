// The mutation check (testing.md rule 12; `test/mutate.ts`) for the owner link's page and the sign-in the browser
// keeps. Run by hand (with `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`), not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/sign-in/test/mutations.ts [--rule=<rule>...]

import { type Mutation, mutate } from "../../../test/mutate.ts";

const S = "plugins/sign-in";

/** The mutations, one per rule. */
const MUTATIONS: readonly Mutation[] = [
	{
		rule: "a refused owner link falls back to the sign-in the browser keeps",
		file: `${S}/link-page.ts`,
		find: '"  else fallBack(); };",',
		replace: '"  else used(); };",',
		tests: [`${S}/test/link-page.test.ts`],
		fails: 'location.pathname === "/"',
	},
	{
		rule: "the fallback opens Pi only while the server accepts the sign-in kept",
		file: `${S}/link-page.ts`,
		find: "\"    .then((r) => r.ok ? location.replace('/') : used(), used);\",",
		replace: "\"    .then(() => location.replace('/'), used);\",",
		tests: [`${S}/test/link-page.test.ts`],
		fails: "This link is used up or expired.",
	},
	{
		rule: "the owner link is tried first, also in a browser signed in already",
		file: `${S}/link-page.ts`,
		find: '"  else fallBack(); };",\n\t\t"post({ token }).then(done);",',
		replace: '"  else fallBack(); };",\n\t\t"kept ? fallBack() : post({ token }).then(done);",',
		tests: [`${S}/test/link-page.test.ts`],
		fails: "a new sign-in from the fresh link",
	},
];

await mutate(MUTATIONS);
