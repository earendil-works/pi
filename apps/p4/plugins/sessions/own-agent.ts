// `OwnAgent` served (target §9, "A is served on the server"): a session's worker's object on the server.
// Admitted for that worker only and only while the session is a workspace of the World: denied once archived or
// removed, which is how the worker learns its session's work ended. A report goes through the fence with the worker's
// incarnation (Chord's, never the report's); the session's facts are published (only when the World shows others)
// before the report is answered.

import {
	type Admission,
	type AdmitSelf,
	allow,
	constant,
	deny,
	type FacetHost,
	type P4Principal,
	type SessionId,
	type Watchable,
} from "@earendil-works/p4/v1";
import { callerKey, Gives, ServerRuntime } from "@earendil-works/p4/v1/server";
import type { AgentThingId } from "./contract.ts";
import { FactsPublisher } from "./facts.ts";
import { nameSession } from "./first-message-name.ts";
import { messages } from "./messages.ts";
import { type FollowedSettings, OwnAgent } from "./own.ts";
import { AgentStore } from "./store.ts";

/** Serves `OwnAgent` on `host`. */
export function serveOwnAgent(host: FacetHost<P4Principal>): void {
	host.serve(
		OwnAgent,
		({ session }, _principal, _admitted, self) => {
			const store = self.get(AgentStore, {});
			const facts = self.get(FactsPublisher, {});
			const runtime = self.registry(ServerRuntime);
			const row = self.liveQuery(store.agents.ofSession, { session }, { first: 1 });
			// No agent thing has the empty id: while A's row isn't there, the choices read are none.
			const agentThing = self.derive([row], ([{ rows }]) => ({ agentThing: rows[0]?.agentThing ?? NO_AGENT_THING }));
			return {
				settings: self.derive([row], ([{ rows }]): FollowedSettings | null => {
					const [own] = rows;
					return own === undefined ? null : { main: own.main, model: own.model, location: own.location };
				}),
				choices: self.list("choices", [[store.settings.ofAgentThing, agentThing]]).value,
				archived: self.list("archived", [[store.conversations.archivedOf, agentThing]]).value,
				naming: self.derive([row], ([{ rows }]) => (rows[0]?.standIn ?? "") !== ""),
				report: async (report, ctx) => {
					const answer = await store.report({ session, incarnation: ctx.incarnation, report }, ctx);
					if (answer.kind !== "applied") return answer;
					await facts.publish({ session }, ctx);
					return answer;
				},
				name: async ({ name }, ctx) => {
					await nameSession(store, runtime.value.host, session, name, ctx);
					return null;
				},
			};
		},
		{ admit: admitOwnAgent },
	);
}

/** No agent thing: no thing has the empty id. */
const NO_AGENT_THING = "" as AgentThingId;

/** The denial of a worker whose session is no workspace of the World now (archived or removed). */
const ENDED = deny("sessions: this session's work ended", messages.message("workEnded"));

/**
 * `OwnAgent`'s admission: session `session`'s own worker, while the session is live in the World (what it gives the
 * server: everything there, nothing at an archived or removed workspace).
 */
function admitOwnAgent(
	{ session }: { readonly session: SessionId },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<Record<never, never>>> {
	if (principal.kind !== "worker" || principal.session !== session) {
		return constant(deny("sessions: a session's own worker only"));
	}
	const live = self.get(Gives, { workspace: session, callerKey: callerKey({ kind: "server" }) }).answers;
	return self.derive([live], ([answers]) => (answers[session] === undefined ? ENDED : allow({})));
}
