// `SessionStart` served on a session's worker (target §9, "Keeping a session's work going"): what the server's start
// pass holds to start the worker; it holds nothing and gives nothing, so answering it means the worker's host is up.
// The server only: nobody else starts a worker this way.

import { allow, constant, deny, type FacetHost, type P4Principal } from "@earendil-works/p4/v1";
import { SessionStart } from "./contract.ts";

/** Serves `SessionStart` on `host`. */
export function serveStart(host: FacetHost<P4Principal>): void {
	host.serve(SessionStart, () => ({}), {
		admit: (_params, principal) =>
			constant(principal.kind === "server" ? allow({}) : deny("sessions: the server only starts a worker")),
	});
}
