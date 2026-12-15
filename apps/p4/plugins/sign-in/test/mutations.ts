// The mutation check (testing.md rule 12; `test/mutate.ts`) for sign-in links and verified roster reconciliation.
// Run by hand (with `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`), not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/sign-in/test/mutations.ts [--rule=<rule>...]

import { type Mutation, mutate } from "../../../test/mutate.ts";

const S = "plugins/sign-in";

/** The mutations, one per rule. */
const MUTATIONS: readonly Mutation[] = [
	{
		rule: "a historical owner mapping cannot take over a roster enrollment",
		file: "src/things/plugin-people.ts",
		find: "member.person === undefined || member.person === machineOwner",
		replace: "member.person === undefined",
		tests: [`${S}/test/flow.test.ts`],
		fails: "the historical owner mapping cannot take over an enrollment",
	},
	{
		rule: "a link's page posts with the sign-in the browser keeps",
		file: `${S}/link-page.ts`,
		find: "\"if (kept) headers.authorization = 'Bearer ' + kept;\",",
		replace: "",
		tests: [`${S}/test/link-page.test.ts`],
		fails: "You're already signed in as",
	},
	{
		rule: "a refused link names the person still signed in",
		file: `${S}/link-page.ts`,
		find: "...(signedIn === undefined ? {} : { signedIn: signedIn.name }),",
		replace: "",
		tests: [`${S}/test/invite.test.ts`],
		fails: "a refused invite names the person still signed in",
	},
	{
		rule: "the page says still signed in only when the answer names someone",
		file: `${S}/link-page.ts`,
		find: "if (typeof answer?.signedIn !== 'string' || answer.signedIn === '') return;",
		replace: "",
		tests: [`${S}/test/link-page.test.ts`],
		fails: 'document.getElementById("still").hidden',
	},
	{
		rule: "the page shows the name as text",
		file: `${S}/link-page.ts`,
		find: "document.getElementById('who').textContent = answer.signedIn;",
		replace: "document.getElementById('who').innerHTML = answer.signedIn;",
		tests: [`${S}/test/link-page.test.ts`],
		fails: 'document.getElementById("who").textContent === "<img src=x onerror=alert(1)>"',
	},
	{
		rule: "a refused owner link answers whom the browser is still signed in as",
		file: `${S}/owner.ts`,
		find: "return linkRefused(await signedInPerson(ctx));",
		replace: "return linkRefused(undefined);",
		tests: [`${S}/test/owner.test.ts`],
		fails: "a refused owner link names the person still signed in",
	},
];

await mutate(MUTATIONS);
