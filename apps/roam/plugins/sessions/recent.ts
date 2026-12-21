// `RecentFolders { machine }` on the server: a person's own recent folders on a machine, for the folder picker, a list.
// The person's rows come from the principal, never from params.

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
import { messages } from "./messages.ts";
import { RecentFolders } from "./own.ts";
import { AgentStore } from "./store.ts";

/** Serves `RecentFolders` on `host`, for a person. */
export function serveRecentFolders(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		RecentFolders,
		({ machine }, principal, _admitted, self) => {
			// Admitted only for a person (`admitPerson`): the principal is one.
			const { person } = principal as Extract<PiRoamPrincipal, { kind: "person" }>;
			const store = self.get(AgentStore, {});
			// Whole: the table keeps at most `RECENT_FOLDERS` per person and machine (`used`, store.ts).
			return { folders: self.list("folders", [[store.recent.ofMachine, { person, machine }]]).value };
		},
		{ admit: admitPerson },
	);
}

/** Any person: each reads only their own rows. */
const PERSON: Admission<Record<never, never>> = allow({});
const NOT_A_PERSON = deny("sessions: only a person has recent folders", messages.message("noRecent"));

/** Admits any person principal. */
function admitPerson(_params: object, principal: PiRoamPrincipal, _self: AdmitSelf): Watchable<Admission<object>> {
	return constant(principal.kind === "person" ? PERSON : NOT_A_PERSON);
}
