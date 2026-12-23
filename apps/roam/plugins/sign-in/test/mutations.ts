// The mutation check (testing.md rule 12; `test/mutate.ts`) for sign-in links and verified roster reconciliation.
// Run by hand (with `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`), not by `npm test`:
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
	{
		rule: "a token on a relayed request is honoured only under the identity its sign-in is of",
		file: `${S}/sign-ins.ts`,
		find: "return identity !== undefined && identity.provider === signedIn.provider && identity.subject === signedIn.subject;",
		replace: "return true;",
		tests: [`${S}/test/relayed.test.ts`],
		fails: "the owner's token under Cy's identity",
	},
	{
		rule: "a relay's route signs in only a person with a role",
		file: `${S}/relayed.ts`,
		find: "if (!(await until(roles.persons, () => true, ctx)).includes(person)) return undefined;",
		replace: "",
		tests: [`${S}/test/relayed.test.ts`],
		fails: "status: 200",
	},
	{
		rule: "a joining identity does not sign in at a relay's route",
		file: `${S}/relayed.ts`,
		find: 'return identity?.kind === "joining" ? undefined : identity;',
		replace: "return identity;",
		tests: [`${S}/test/relayed.test.ts`],
		fails: '"identity":"joining"',
	},
	{
		rule: "signing out through a relay with identities names where the page leaves to",
		file: `${S}/sign-out.ts`,
		find: 'if (relayed.kind === "relayed") return { kind: "json", value: { leave: relayed.source.leave } };',
		replace: "",
		tests: [`${S}/test/relayed.test.ts`],
		fails: "204 !== 200",
	},
	{
		rule: "a link on a relayed request is redeemed for the identity the relay names",
		file: `${S}/invite.ts`,
		find: "? newcomer(link, name, { provider, subject }, label, ctx)",
		replace: "? newcomer(link, name, undefined, label, ctx)",
		tests: [`${S}/test/relayed.test.ts`],
		fails: "the identity of the post's request is the newcomer's",
	},
	{
		rule: "the owner never redeems a link on a relayed request",
		file: `${S}/invite.ts`,
		find: 'if (identity === undefined || identity.kind === "owner" || !(await maySignIn(identity, ctx))) {',
		replace: "if (identity === undefined || !(await maySignIn(identity, ctx))) {",
		tests: [`${S}/test/relayed.test.ts`],
		fails: '"identity":"owner"',
	},
	{
		rule: "an admission is signed in again only while one of its sign-ins lives",
		file: `${S}/relayed.ts`,
		find: 'return identity.kind !== "admission" || (await livesBesides(identity, undefined, ctx));',
		replace: "return true;",
		tests: [`${S}/test/relayed.test.ts`],
		fails: "the route makes no sign-in of an ended admission",
	},
	{
		rule: "a relay is told of a redemption for a joining identity before the answer",
		file: `${S}/invite.ts`,
		find: "await relayed.source.joined(relayed.identity, ctx);",
		replace: "",
		tests: [`${S}/test/relayed.test.ts`],
		fails: "the relay was told",
	},
	{
		rule: "an admission's sign-in made as its last one ended does not stand",
		file: `${S}/relayed.ts`,
		find: 'if (identity.kind !== "admission" || (await livesBesides(identity, signIn, ctx))) return token;',
		replace: "return token;",
		tests: [`${S}/test/relayed.test.ts`],
		fails: "the sign-in made as its admission ended stands",
	},
	{
		rule: "the invite page in the shell says ready only once it shows something",
		file: `${S}/link-page.ts`,
		find: '"let shell; let sequence = 0; let shown = false;",',
		replace: '"let shell; let sequence = 0; let shown = true;",',
		tests: [`${S}/test/link-page-framed.test.ts`],
		fails: "says no ready while a browser signed in redeems",
	},
];

await mutate(MUTATIONS);
