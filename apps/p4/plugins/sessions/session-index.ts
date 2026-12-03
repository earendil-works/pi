// `SessionIndex` served (`contract.server.ts`): the agent things' store's `index`, handed out as it is, so another
// plugin reads the sessions there are by id or in id order and never the store's other members.

import type { FacetHost, P4Principal } from "@earendil-works/p4/v1";
import { SessionIndex } from "./contract.server.ts";
import { AgentStore } from "./store.ts";

/** Serves `SessionIndex` on `host`. */
export function serveSessionIndex(host: FacetHost<P4Principal>): void {
	host.serve(SessionIndex, (_params, self) => ({ sessions: self.get(AgentStore, {}).index }));
}
