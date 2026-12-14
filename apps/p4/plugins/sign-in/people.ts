// `PeopleSignIns` (`contract.ts`): every person's sign-ins counted for the owners (This Pi's All people), a whole list
// over `SignIns.people` (one row per person, a sign-in's use changing its person's row alone: `people-rows.ts`). And an
// owner's End sign-ins of a person who is no owner. Owners only.

import { type FacetHost, invalid, type P4Principal } from "@earendil-works/p4/v1";
import { admitOwner, callerKey, OwnerAccess } from "@earendil-works/p4/v1/server";
import { SignIns } from "./contract.server.ts";
import { PeopleSignIns } from "./contract.ts";
import { messages } from "./messages.ts";

/** Serves `PeopleSignIns` on `host`. */
export function servePeople(host: FacetHost<P4Principal>): void {
	host.serve(
		PeopleSignIns,
		(_params, _principal, _admitted, self) => {
			const signIns = self.get(SignIns, {});
			return {
				// Whole: one row per person with a sign-in, a Pi's people.
				people: self.list("people", signIns.people).value,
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
