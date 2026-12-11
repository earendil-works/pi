// `SessionWorker { session }` on the server: whether the session's worker runs now, followed from the base's record of
// each session's current worker (`ServerRuntime.followWorker`), for pages that read a worker's object only while it
// runs. Holding it never starts a worker; admitted like the presence: a person let in on the agent thing, the server.

import { type Admission, allow, constant, deny, type FacetHost, type P4Principal } from "@earendil-works/p4/v1";
import { callerKey, ServerRuntime, SessionAccess } from "@earendil-works/p4/v1/server";
import { SessionWorker } from "./contract.ts";

/** Serves `SessionWorker` on `host`. */
export function serveSessionWorker(host: FacetHost<P4Principal>): void {
	host.serve(
		SessionWorker,
		({ session }, _principal, _admitted, self) => {
			const runtime = self.registry(ServerRuntime);
			return { running: self.follow((observer, ctx) => runtime.value.followWorker(session)(observer, ctx)) };
		},
		{
			admit: ({ session }, principal, self) => {
				switch (principal.kind) {
					case "server":
						return constant(ADMITTED);
					case "worker":
						return constant(REFUSED);
					case "person": {
						const { answer } = self.get(SessionAccess, { session, callerKey: callerKey(principal) });
						return self.derive([answer], ([given]) => (given === null ? REFUSED : ADMITTED));
					}
				}
			},
		},
	);
}

const ADMITTED: Admission<Record<string, never>> = allow({});

const REFUSED: Admission<never> = deny("sessions: no access to this session");
