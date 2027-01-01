// What other plugins' worker code does to a conversation (`Conversations`), as the running plugin does it (`stop.ts`).

import type { FacetHost, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { Conversations } from "./contract.worker.ts";
import { emptyQueue, stopConversation } from "./stop.ts";

/** Serves `Conversations`. */
export function serveConversations(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Conversations, {
		compose: () => ({
			stop: ({ open, conversation }, context) => stopConversation(open, conversation, context),
			emptyQueue: ({ open, conversation }, context) => emptyQueue(open, conversation, context),
		}),
	});
}
