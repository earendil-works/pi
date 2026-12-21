// `ConversationChoice { session, conversation }` served (target §18, `SessionComposer`): one conversation's model
// choice, its subagent's name and whether it is archived, from the agent thing's store by key (its own choice, the
// session's desired row, its observed row), so a composer or a breadcrumb reads its conversation alone and no list of
// the session's. The session's agent thing is found as `SessionAccess` finds it (`SessionOf`). For people let in on it
// and the server (`admitLetIn`): no worker holds it.

import type { FacetHost, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { ConversationChoice } from "./contract.ts";
import { admitLetIn, SessionOf } from "./session-access.ts";
import { AgentStore } from "./store.ts";

/** Serves `ConversationChoice` on `host`. */
export function serveConversationChoice(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		ConversationChoice,
		({ session, conversation }, _principal, _admitted, self) => {
			const store = self.get(AgentStore, {});
			const agentThing = self.derive([self.get(SessionOf, { session }).agentThing], ([id]) => ({ agentThing: id }));
			const keyed = self.derive([agentThing], ([{ agentThing: id }]) => ({ agentThing: id, conversation }));
			const desired = self.liveQuery(store.desired.one, agentThing, { first: 1 });
			const own = self.liveQuery(store.settings.one, keyed, { first: 1 });
			const observed = self.liveQuery(store.observed.one, keyed, { first: 1 });
			return {
				// Its own choice, else what it follows: the session's model for the main conversation, a subagent's
				// observed model for another (`null`: none yet).
				model: self.derive([own, desired, observed], ([mine, session, seen]) => {
					const chosen = mine.rows[0]?.model;
					if (chosen !== undefined) return chosen;
					const row = session.rows[0];
					if (row !== undefined && row.main === conversation) return row.model;
					return seen.rows[0]?.model ?? null;
				}),
				name: self.derive([own], ([{ rows }]) => rows[0]?.name ?? null),
				archived: self.derive([observed], ([{ rows }]) => rows[0]?.archived === true),
			};
		},
		{ admit: admitLetIn },
	);
}
