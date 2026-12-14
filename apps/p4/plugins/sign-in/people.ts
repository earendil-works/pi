// `PeopleSignIns` (`contract.ts`): every person's sign-ins counted for the owners (This Pi's All people), served from
// `SignIns`' rows read whole and live (a Pi's sign-ins are its people's devices: tens to hundreds), grouped by the
// person each signs in. A row changes at most once a minute per sign-in in use (its last use), so the grouping runs at
// that pace while an owner watches. And an owner's End sign-ins of a person who is no owner. Owners only.

import { type EpochMs, type FacetHost, invalid, type P4Principal, type PersonId } from "@earendil-works/p4/v1";
import { admitOwner, callerKey, OwnerAccess } from "@earendil-works/p4/v1/server";
import { SignIns } from "./contract.server.ts";
import { PeopleSignIns, type PersonSignIns } from "./contract.ts";
import { messages } from "./messages.ts";

/** Serves `PeopleSignIns` on `host`. */
export function servePeople(host: FacetHost<P4Principal>): void {
	host.serve(
		PeopleSignIns,
		(_params, _principal, _admitted, self) => {
			const signIns = self.get(SignIns, {});
			const all = self.list("all", [[signIns.rows.all, {}]]);
			return {
				people: self.derive([all.value], ([{ rows }]) => countedByPerson(rows)),
				endSignIns: async ({ person }, ctx) => {
					// A caller key reads the person's id alone (the name is no part of it).
					const access = await ctx.get(OwnerAccess, {
						callerKey: callerKey({ kind: "person", person, name: "" }),
					});
					if (access.owner.value) {
						throw invalid("args", `sign-in: ${person} is an owner`, {
							message: messages.message("ownerNotSignedOut"),
						});
					}
					await signIns.revokeOf({ persons: [person] }, ctx);
					return null;
				},
			};
		},
		{ admit: admitOwner },
	);
}

/** One row per person with sign-ins in `rows`: how many, and the latest last use; by person. */
function countedByPerson(
	rows: readonly { readonly principal: P4Principal; readonly lastUsedAt: EpochMs }[],
): PersonSignIns[] {
	const byPerson = new Map<PersonId, PersonSignIns>();
	for (const { principal, lastUsedAt } of rows) {
		// A sign-in's principal is always its person's (`SignIns.issue`).
		if (principal.kind !== "person") continue;
		const seen = byPerson.get(principal.person);
		byPerson.set(principal.person, {
			person: principal.person,
			count: (seen?.count ?? 0) + 1,
			lastUsedAt: seen === undefined || lastUsedAt > seen.lastUsedAt ? lastUsedAt : seen.lastUsedAt,
		});
	}
	return [...byPerson.values()].sort((a, b) => (a.person < b.person ? -1 : a.person > b.person ? 1 : 0));
}
