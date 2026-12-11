// `RecentFolders { machine }` on the server (the folder picker's Recent): a person's own recent folders on a machine,
// newest first, from the agent thing's store (`AgentStore.recent`, written when they make or move a session), read
// live while the picker holds it. For a person only, whose rows come from the principal, never from params.

import {
	type Admission,
	type AdmitSelf,
	allow,
	constant,
	deny,
	type FacetHost,
	type P4Principal,
	type Watchable,
} from "@earendil-works/p4/v1";
import { RecentFolders } from "./contract.ts";
import { messages } from "./messages.ts";
import { AgentStore } from "./store.ts";
import { RECENT_FOLDERS } from "./tables.ts";

/** Serves `RecentFolders` on `host`, for a person. */
export function serveRecentFolders(host: FacetHost<P4Principal>): void {
	host.serve(
		RecentFolders,
		({ machine }, principal, _admitted, self) => {
			// Admitted only for a person (`admitPerson`): the principal is one.
			const { person } = principal as Extract<P4Principal, { kind: "person" }>;
			const store = self.get(AgentStore, {});
			const rows = self.liveQuery(store.recent.ofMachine, { person, machine }, { first: RECENT_FOLDERS });
			return { folders: self.derive([rows], ([{ rows }]) => rows) };
		},
		{ admit: admitPerson },
	);
}

/** Any person: each reads only their own rows. */
const PERSON: Admission<Record<never, never>> = allow({});
const NOT_A_PERSON = deny("sessions: only a person has recent folders", messages.message("noRecent"));

/** Admits any person principal. */
function admitPerson(_params: object, principal: P4Principal, _self: AdmitSelf): Watchable<Admission<object>> {
	return constant(principal.kind === "person" ? PERSON : NOT_A_PERSON);
}
