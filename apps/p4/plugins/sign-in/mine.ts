// `MySignIns` (`contract.ts`): a person's own sign-ins, served from `SignIns`' rows of that person, the latest used
// first (a list the caller pages through, followed only while watched), each with its provider's title as the
// providers' registry has it now (live); ending one of theirs goes through `SignIns.revoke`, which closes its links.
// One object per person, held by every device of theirs: nothing in it is one device's.

import { type FacetHost, forbidden, mapShared, type P4Principal } from "@earendil-works/p4/v1";
import { type SignInProvider, SignInProviders, SignIns } from "./contract.server.ts";
import { type MySignIn, MySignIns } from "./contract.ts";

/** Serves `MySignIns` on `host`. */
export function serveMine(host: FacetHost<P4Principal>): void {
	host.serve(MySignIns, (_params, principal, self) => {
		if (principal.kind !== "person") throw forbidden("sign-in: `MySignIns` is a person's own");
		const signIns = self.get(SignIns, {});
		const providers = self.registry(SignInProviders);
		const person = principal.person;
		// A `listOf` member: Chord follows the list only while the caller watches it.
		const list = self.list("mine", [[signIns.rows.ofPersonByLastUse, { person }]], { first: PAGE });
		// One mapper per providers value: a row that did not change keeps its shown object, so a sign-in's use makes one
		// new row, not every row again.
		let naming:
			| { readonly byName: ReadonlyMap<string, SignInProvider>; readonly map: (rows: readonly Row[]) => MySignIn[] }
			| undefined;
		return {
			list: self.derive([list.value, providers], ([{ rows, moreAfter }, byName]) => {
				if (naming?.byName !== byName) naming = { byName, map: mapShared((row: Row) => shown(row, byName)) };
				return { rows: naming.map(rows), moreAfter };
			}),
			more: (ctx) => list.more(ctx),
			revoke: ({ signIn }, ctx) => signIns.revoke({ person, signIn }, ctx),
		};
	});
}

/** A row of `SignIns` as the list reads it. */
type Row = Omit<MySignIn, "via">;

/** How many sign-ins a page of the list holds. */
const PAGE = 50;

/**
 * A row of `SignIns` as the caller reads it: without its subject or principal, with its provider's title from the
 * providers there now (`byName`, live).
 */
function shown(row: Row, byName: ReadonlyMap<string, SignInProvider>): MySignIn {
	const { signIn, provider, label, kind, createdAt, lastUsedAt } = row;
	const via = byName.get(provider)?.title;
	return { signIn, provider, ...(via === undefined ? {} : { via }), label, kind, createdAt, lastUsedAt };
}
