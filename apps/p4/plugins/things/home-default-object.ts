// The `HomeDefault` object (`home-default.ts`): the install's default home view from the things store's one row, live,
// for every person; its tick `set`, granted while the caller has the owner flag (`OwnerAccess`, live: the flag taken
// cuts `setView` off a held object), gives `setView`, the store's `setHomeView`. A session's agent and the server get
// none: the default is the page's, and server code reads the store.

import {
	type Admission,
	type AdmitSelf,
	allow,
	constant,
	deny,
	type FacetHost,
	type P4Principal,
	type TickName,
	type Watchable,
} from "@earendil-works/p4/v1";
import { callerKey } from "@earendil-works/p4/v1/server";
import { OwnerAccess, ThingsStore } from "./contract.server.ts";
import { HomeDefault } from "./home-default.ts";

/** What a holder of `HomeDefault` is admitted with: `set` for an owner, nothing for anyone else. */
type HomeDefaultAdmitted = { readonly granted: TickName<typeof HomeDefault>[] };

/** Serves `HomeDefault` on `host`. */
export function serveHomeDefault(host: FacetHost<P4Principal>): void {
	host.serve(
		HomeDefault,
		(_params, _principal, _admitted, self) => {
			const store = self.get(ThingsStore, {});
			const row = self.liveQuery(store.home.one, {}, { first: 1 });
			return {
				view: self.derive([row], ([{ rows }]) => rows[0]?.view ?? null),
				setView: ({ view }, ctx) => store.setHomeView({ view }, ctx),
			};
		},
		{ admit: admitHomeDefault },
	);
}

const NOT_A_PERSON: Admission<never> = deny("things: the install's home is a person's");

const OWNER: Admission<HomeDefaultAdmitted> = allow({ granted: ["set"] });

const PERSON: Admission<HomeDefaultAdmitted> = allow({ granted: [] });

/** A person: `set` while they have the owner flag, else nothing given; anyone else denied. */
function admitHomeDefault(
	_params: Record<never, never>,
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<HomeDefaultAdmitted>> {
	if (principal.kind !== "person") return constant(NOT_A_PERSON);
	const access = self.get(OwnerAccess, { caller: callerKey(principal) });
	return self.derive([access.owner], ([owner]) => (owner ? OWNER : PERSON));
}
