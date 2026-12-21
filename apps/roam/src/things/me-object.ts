// The `Me` object: who the caller is, for themselves (target §18's `useMe`). The server holds none.
// A person's name and owner flag are read live from the things store; while their row is gone, their sign-in's name and
// no owner flag (their sign-ins end with them).

import { constant, type FacetHost, forbidden, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { ThingsStore } from "./contract.server.ts";
import { Me } from "./me.ts";

/** Serves `Me` on `host`. */
export function serveMe(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Me, (_params, principal, self) => {
		switch (principal.kind) {
			case "worker":
				return { me: constant({ kind: "agent" as const, session: principal.session }) };
			case "server":
				throw forbidden("things: `Me` is a person's or an agent's");
			case "person": {
				const { person, name } = principal;
				const found = self.liveQuery(self.get(ThingsStore, {}).persons.one, { person }, { first: 1 });
				return {
					me: self.derive([found], ([{ rows }]) => ({
						kind: "person" as const,
						person,
						name: rows[0]?.name ?? name,
						owner: rows[0]?.owner ?? false,
					})),
				};
			}
		}
	});
}
