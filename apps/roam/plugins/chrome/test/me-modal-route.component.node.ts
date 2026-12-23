// What the person's own modal route's component tests do in the test process: the person's other sign-ins, made as the
// server makes them, at times of the case's.

import { BACKGROUND_CONTEXT as context, type PersonId, type SignInId } from "@earendil-works/pi-roam/v1";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { caseServer } from "../../../src/api/v1/testing/in-page/case-server.ts";

/** The person's sign-in the page came with: the only one before a case makes more. */
export async function ownSignIn(person: PersonId): Promise<SignInId> {
	return caseServer().host.root(async (ctx) => {
		const { items } = await (await ctx.get(SignIns, {})).rows.ofPersonByLastUse.page({ person }, 2, ctx);
		if (items.length !== 1) throw new Error("the page's person has another sign-in already");
		return items[0]!.signIn;
	}, context);
}

/** Signs `person` in once more for each of `labels`, a minute apart, the last the latest used. */
export async function signedIn(
	person: PersonId,
	labels: readonly { readonly label: string; readonly provider: string }[],
): Promise<readonly SignInId[]> {
	const { now } = Date;
	const start = now();
	return caseServer().host.root(async (ctx) => {
		const signIns = await ctx.get(SignIns, {});
		const made: SignInId[] = [];
		try {
			for (const [at, { label, provider }] of labels.entries()) {
				Date.now = () => start + (at + 1) * 60_000;
				const { signIn } = await signIns.issue(
					{ person, name: "Anna", provider, subject: person, label, kind: "browser" },
					ctx,
				);
				made.push(signIn);
			}
		} finally {
			Date.now = now;
		}
		return made;
	}, context);
}
