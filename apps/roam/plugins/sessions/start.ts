// `SessionStart` served on a session's worker: what the server's start pass holds to start the worker.
// It holds nothing and gives nothing, so answering it means the worker's host is up. Only the server starts a worker
// this way.

import { allow, constant, deny, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { SessionStart } from "./contract.ts";

/** Serves `SessionStart` on `host`. */
export function serveStart(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(SessionStart, () => ({}), {
		admit: (_params, principal) =>
			constant(principal.kind === "server" ? allow({}) : deny("sessions: the server only starts a worker")),
	});
}
