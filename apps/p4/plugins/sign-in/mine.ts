// `MySignIns` (`contract.ts`): a person's own sign-ins, served from `SignIns`' rows of that person (a list the caller
// pages through, followed only while watched), each with its provider's title as the providers' registry has it now
// (live), the sign-in the caller is on, and ending one of theirs through `SignIns.revoke`, which closes its links.

import {
	type Ctx,
	constant,
	type FacetHost,
	forbidden,
	type P4Principal,
	type Reference,
	type Self,
	type Watchable,
} from "@earendil-works/p4/v1";
import { SignInProviders, SignIns } from "./contract.server.ts";
import { type MySignIn, MySignIns } from "./contract.ts";

/** Serves `MySignIns` on `host`. */
export function serveMine(host: FacetHost<P4Principal>): void {
	host.serve(MySignIns, (_params, principal, self) => {
		if (principal.kind !== "person") throw forbidden("sign-in: `MySignIns` is a person's own");
		const signIns = self.get(SignIns, {});
		const person = principal.id;
		// A `listOf` member: Chord follows the list only while the caller watches it.
		const list = signInList(self, signIns, person);
		return {
			list: list.value,
			more: (ctx) => list.more(ctx),
			current: constant(principal.signIn ?? ""),
			revoke: ({ id }, ctx) => signIns.revoke({ person, id }, ctx),
		};
	});
}

/** How many sign-ins a page of the list holds. */
const PAGE = 50;

/** The pages of a person's sign-ins the caller loaded, and how to load the next. */
type SignInList = {
	readonly value: Watchable<{ rows: MySignIn[]; moreAfter: boolean }>;
	readonly more: (ctx: Ctx<P4Principal>) => Promise<null>;
};

/**
 * `person`'s sign-ins as pages of a Chord list, by the time they were made, each without its subject or principal and
 * with its provider's title.
 */
function signInList(self: Self<P4Principal>, signIns: Reference<typeof SignIns>, person: string): SignInList {
	const list = self.list("mine", [[signIns.rows.ofPerson, { person }]], { first: PAGE });
	const providers = self.registry(SignInProviders);
	const value = self.derive([list.value, providers], ([{ rows, moreAfter }, byName]) => ({
		rows: rows.map(({ id, provider, label, kind, created, lastUsed }) => {
			const via = byName?.get(provider)?.title;
			return { id, provider, ...(via === undefined ? {} : { via }), label, kind, created, lastUsed };
		}),
		moreAfter,
	}));
	return { value, more: (ctx) => list.more(ctx) };
}
