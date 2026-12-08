// The `Person` object (target §10): what a person holds of themself and an owner of anyone, one per person and caller.
// Its admission: the person themself, granted the tick `rename` (`renamePerson`); an owner (the flag read live, as
// `OwnerAccess` reads it), granted `manage` (`removePerson`, `endSignIns`) on a person who is no owner (live too: a
// person turned owner takes it back); anyone else, a session's agent and the server denied with `notGiven`; everyone
// while the person's row exists (a removed person denies every holder). Its info is the person's row read live, their
// groups a whole list of the store's (one row per source), and its methods the store's writes, which check the owner
// again at their turn.

import {
	type Admission,
	type AdmitSelf,
	allow,
	constant,
	deny,
	type FacetHost,
	type P4Principal,
	type PersonId,
	type TickName,
	type Watchable,
} from "@earendil-works/p4/v1";
import { callerKey } from "@earendil-works/p4/v1/server";
import { callerOfPrincipal } from "./callers.ts";
import { OwnerAccess, ThingsStore } from "./contract.server.ts";
import { messages } from "./messages.ts";
import { Person } from "./person.ts";

/**
 * What a holder of `Person` is admitted with: the tick granted (`rename` to the person themself; `manage` to an owner on
 * a person who is no owner, none on an owner).
 */
type PersonAdmitted = { readonly granted: TickName<typeof Person>[] };

/** The denial of a caller the person is not, who isn't an owner (or of anyone, once the person is gone). */
const DENIED: Admission<never> = deny(
	"things: only this person and the owners hold them",
	messages.message("notGiven"),
);

/** An owner's admission on another owner, and on a person who is none: one value each, so re-admits nobody unchanged. */
const OWNER_HELD: Admission<PersonAdmitted> = allow({ granted: [] });
const MANAGED: Admission<PersonAdmitted> = allow({ granted: ["manage"] });

/** Serves `Person` on `host`. */
export function servePerson(host: FacetHost<P4Principal>): void {
	host.serve(
		Person,
		({ person }, principal, _admitted, self) => {
			const store = self.get(ThingsStore, {});
			const caller = callerOfPrincipal(principal);
			const found = self.liveQuery(store.persons.one, { person }, { first: 1 });
			return {
				// The admission denies once the row is gone, so a row is there while this object is.
				info: self.derive([found], ([{ rows }]) => ({
					person,
					name: rows[0]?.name ?? "",
					owner: rows[0]?.owner ?? false,
				})),
				// A `listOf` member read whole: read only while the caller watches it.
				groups: self.list("groups", [[store.personGroups.ofPerson, { person }]]).value,
				renamePerson: ({ name }, ctx) => store.renamePerson({ person, name }, ctx),
				removePerson: (ctx) => store.removePerson({ person, caller }, ctx),
				endSignIns: (ctx) => store.endSignIns({ person, caller }, ctx),
			};
		},
		{ admit: admitPerson },
	);
}

/**
 * The person's admission, while their row exists: the person themself with `rename`, an owner (live) with `manage` on
 * a person who is no owner, anyone else nothing.
 */
function admitPerson(
	{ person }: { readonly person: PersonId },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<PersonAdmitted>> {
	const row = self.liveQuery(self.get(ThingsStore, {}).persons.one, { person }, { first: 1 });
	if (principal.kind === "person" && principal.person === person) {
		return self.derive([row], ([{ rows }]) => (rows[0] === undefined ? DENIED : allow({ granted: ["rename"] })));
	}
	if (principal.kind !== "person") return constant(DENIED);
	const owner = self.get(OwnerAccess, { callerKey: callerKey(principal) }).owner;
	return self.derive([row, owner], ([{ rows }, isOwner]) => {
		if (rows[0] === undefined || !isOwner) return DENIED;
		return rows[0].owner ? OWNER_HELD : MANAGED;
	});
}
