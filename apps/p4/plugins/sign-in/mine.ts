// `MySignIns` (`contract.ts`): a person's own sign-ins, served from `SignIns`' rows of that person: the one the caller
// is on, by its key, and the others the latest used first (a list the caller pages through, followed only while
// watched), each with its provider's title as the providers' registry has it now (live); ending one of theirs goes
// through `SignIns.revoke`, which closes its links.

import { constant, type FacetHost, forbidden, type P4Principal } from "@earendil-works/p4/v1";
import { type SignInProvider, SignInProviders, SignIns } from "./contract.server.ts";
import { type MySignIn, MySignIns } from "./contract.ts";

/** Serves `MySignIns` on `host`. */
export function serveMine(host: FacetHost<P4Principal>): void {
	host.serve(MySignIns, (_params, principal, self) => {
		if (principal.kind !== "person") throw forbidden("sign-in: `MySignIns` is a person's own");
		const signIns = self.get(SignIns, {});
		const providers = self.registry(SignInProviders);
		const person = principal.id;
		const current = principal.signIn;
		// A `listOf` member: Chord follows the list only while the caller watches it.
		const list = self.list("mine", [[signIns.rows.ofPersonByLastUse, { person }]], { first: PAGE });
		return {
			current:
				current === undefined
					? constant(null)
					: self.derive(
							[self.liveQuery(signIns.rows.one, { id: current }, { first: 1 }), providers],
							([{ rows }, byName]) => (rows[0] === undefined ? null : shown(rows[0], byName)),
						),
			// The current sign-in is `current`, never one of the list's rows.
			list: self.derive([list.value, providers], ([{ rows, moreAfter }, byName]) => ({
				rows: rows.filter(({ id }) => id !== current).map((row) => shown(row, byName)),
				moreAfter,
			})),
			more: (ctx) => list.more(ctx),
			revoke: ({ id }, ctx) => signIns.revoke({ person, id }, ctx),
		};
	});
}

/** How many sign-ins a page of the list holds. */
const PAGE = 50;

/**
 * A row of `SignIns` as the caller reads it: without its subject or principal, with its provider's title from the
 * providers there now (`byName`, live).
 */
function shown(row: Omit<MySignIn, "via">, byName: ReadonlyMap<string, SignInProvider>): MySignIn {
	const { id, provider, label, kind, created, lastUsed } = row;
	const via = byName.get(provider)?.title;
	return { id, provider, ...(via === undefined ? {} : { via }), label, kind, created, lastUsed };
}
