// The mutation check (testing.md rule 12; `test/mutate.ts`) for the owner link's rules about a browser signed in
// already. Run by hand (with `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN` for the page's rule), not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/sign-in/test/mutations.ts [--rule=<rule>...]

import { type Mutation, mutate } from "../../../test/mutate.ts";

const S = "plugins/sign-in";

/** The mutations, one per rule. */
const MUTATIONS: readonly Mutation[] = [
	{
		rule: "a link not valid opens Pi for the owner signed in already",
		file: `${S}/owner.ts`,
		find: 'return (await signedInAsOwner(ctx)) ? linkAnswer("/") : { kind: "error", status: 403 };',
		replace: 'return { kind: "error", status: 403 };',
		tests: [`${S}/test/owner.test.ts`],
		fails: "a used link opens Pi for the owner",
	},
	{
		rule: "only the owner signed in is let in by a link not valid",
		file: `${S}/owner.ts`,
		find: "return me.person === (await (await ctx.get(ThingsStore, {})).machineOwner({}, ctx)).person;",
		replace: "return true;",
		tests: [`${S}/test/owner.test.ts`],
		fails: "a person not the owner is refused",
	},
	{
		rule: "a valid link is used up by the owner signed in already, as at a first use",
		file: `${S}/owner.ts`,
		find: "if (!ownerLink.consume(body.token)) {",
		replace: "if ((await signedInAsOwner(ctx)) || !ownerLink.consume(body.token)) {",
		tests: [`${S}/test/owner.test.ts`],
		fails: "a valid link signs the owner in again",
	},
	{
		rule: "the owner link's page sends the browser's own sign-in",
		file: `${S}/link-page.ts`,
		find: "\"if (kept) headers.authorization = 'Bearer ' + kept;\",",
		replace: "",
		tests: [`${S}/test/link-page.test.ts`],
		fails: 'location.pathname === "/"',
	},
];

await mutate(MUTATIONS);
