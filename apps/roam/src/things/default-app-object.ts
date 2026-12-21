// The `DefaultApp` object: the install's default app, live, for every person; `setApp` for an owner.
// The tick `set` is granted while the caller has the owner flag (`OwnerAccess`), live: the flag taken cuts `setApp` off
// a held object. A session's agent and the server get none: the default is the page's, and server code reads the store.

import {
	type Admission,
	type AdmitSelf,
	allow,
	constant,
	deny,
	type FacetHost,
	type PiRoamPrincipal,
	type TickName,
	type Watchable,
} from "@earendil-works/pi-roam/v1";
import { callerKey } from "@earendil-works/pi-roam/v1/server";
import { OwnerAccess, ThingsStore } from "./contract.server.ts";
import { DefaultApp } from "./default-app.ts";

/** What a holder of `DefaultApp` is admitted with: `set` for an owner, nothing for anyone else. */
type DefaultAppAdmitted = { readonly granted: TickName<typeof DefaultApp>[] };

/** Serves `DefaultApp` on `host`. */
export function serveDefaultApp(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		DefaultApp,
		(_params, _principal, _admitted, self) => {
			const store = self.get(ThingsStore, {});
			const row = self.liveQuery(store.home.one, {}, { first: 1 });
			return {
				app: self.derive([row], ([{ rows }]) => rows[0]?.app ?? null),
				setApp: ({ app }, ctx) => store.setDefaultApp({ app }, ctx),
			};
		},
		{ admit: admitDefaultApp },
	);
}

const NOT_A_PERSON: Admission<never> = deny("things: the install's home is a person's");

const OWNER: Admission<DefaultAppAdmitted> = allow({ granted: ["set"] });

const PERSON: Admission<DefaultAppAdmitted> = allow({ granted: [] });

/** A person: `set` while they have the owner flag, else nothing given; anyone else denied. */
function admitDefaultApp(
	_params: Record<never, never>,
	principal: PiRoamPrincipal,
	self: AdmitSelf,
): Watchable<Admission<DefaultAppAdmitted>> {
	if (principal.kind !== "person") return constant(NOT_A_PERSON);
	const access = self.get(OwnerAccess, { callerKey: callerKey(principal) });
	return self.derive([access.owner], ([owner]) => (owner ? OWNER : PERSON));
}
