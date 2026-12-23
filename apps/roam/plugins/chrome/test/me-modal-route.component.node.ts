// What the person's own modal route's component tests do in the test process: the person's other sign-ins, made as the
// server makes them, at times of the case's.

import { setImmediate } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, type PersonId, type SignInId } from "@earendil-works/pi-roam/v1";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { caseServer } from "@earendil-works/pi-roam/v1/testing";

/** The person's sign-in the page came with: the only one before a case makes more. */
export async function ownSignIn(person: PersonId): Promise<SignInId> {
	return caseServer().host.root(async (ctx) => {
		const { items } = await (await ctx.get(SignIns, {})).rows.ofPersonByLastUse.page({ person }, 2, ctx);
		if (items.length !== 1) throw new Error("the page's person has another sign-in already");
		return items[0]!.signIn;
	}, context);
}

/** Signs `person` in once more for each of `labels`, one after another: the last the latest used. */
export async function signedIn(
	person: PersonId,
	labels: readonly { readonly label: string; readonly provider: string }[],
): Promise<readonly SignInId[]> {
	return caseServer().host.root(async (ctx) => {
		const signIns = await ctx.get(SignIns, {});
		const made: SignInId[] = [];
		for (const { label, provider } of labels) {
			// The list's order is by the millisecond of the last use: no two of them in the same one.
			for (const before = Date.now(); Date.now() === before; ) await setImmediate();
			const { signIn } = await signIns.issue(
				{ person, name: "Anna", provider, subject: person, label, kind: "browser" },
				ctx,
			);
			made.push(signIn);
		}
		return made;
	}, context);
}
