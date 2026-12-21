// The owner check for objects outside the things layer (target §10), and the admission of objects only owners hold.
// The flag is read live from the things store, as `Me` reads it; taking it cuts a held object off.

import {
	type Admission,
	type AdmitSelf,
	allow,
	constant,
	deny,
	type FacetHost,
	type PiRoamPrincipal,
	type Watchable,
} from "@earendil-works/pi-roam/v1";
import { callerKey } from "@earendil-works/pi-roam/v1/server";
import { callerOfKey } from "./callers.ts";
import { OwnerAccess, ThingsStore } from "./contract.server.ts";

/** Serves `OwnerAccess` on `host`: a person's flag from their row, live (none while the row is gone); nobody else's. */
export function serveOwnerAccess(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(OwnerAccess, ({ callerKey: caller }, self) => {
		const of = callerOfKey(caller);
		if (of.kind !== "person") return { owner: constant(false) };
		const found = self.liveQuery(self.get(ThingsStore, {}).persons.one, { person: of.person }, { first: 1 });
		return { owner: self.derive([found], ([{ rows }]) => rows[0]?.owner ?? false) };
	});
}

/** The denial of a caller without the owner flag. */
const NOT_OWNER: Admission<never> = deny("things: the owner's only");

/**
 * The admission of an object only owners hold (its contract declares `admission: obj({})`): allowed while
 * `principal` has the owner flag (`OwnerAccess`, live), denied for anyone else.
 */
export function admitOwner(
	_params: unknown,
	principal: PiRoamPrincipal,
	self: AdmitSelf,
): Watchable<Admission<Record<string, never>>> {
	const access = self.get(OwnerAccess, { callerKey: callerKey(principal) });
	return self.derive([access.owner], ([owner]) => (owner ? allow({}) : NOT_OWNER));
}
