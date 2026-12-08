// `SessionAccess` served (target §9, "Reaching the worker"): a caller's answer on a session's agent thing, the contract
// the base declares and its route to session workers holds per caller before it starts or reaches a worker. A session
// S is found once for all its callers (`SessionOf`: S a `p4.sessions.session`, and its agent thing A by
// the store's keyed read), and each caller's answer is `Gives { S, caller }`'s on A (living in S, of the agent kind):
// the ticks the caller's rung in S gives on the agent kind (target §11; a session's own agents are its Editors), each
// with every tick it gives (the things layer's answers carry their closure). It reads only the World and the stores:
// it never wakes a worker. An archived or removed session gives nobody anything, so it answers `null` for
// everyone.

import { type CallerKey, type FacetHost, forbidden, type P4Principal, SessionId } from "@earendil-works/p4/v1";
import { callerKey, SessionAccess } from "@earendil-works/p4/v1/server";
import { Gives, ThingsStore } from "../things/contract.server.ts";
import { AgentKind, AgentThingId, SessionWorkspace } from "./contract.ts";
import { sessionsPlugin } from "./plugin.ts";
import { AgentStore } from "./store.ts";

/**
 * Session `session`'s agent thing for the server's own code: its id while `session` is a session with one
 * (`NO_AGENT_THING`: none: no workspace of the session kind, or no agent thing yet). One per session, shared by its
 * callers' answers.
 */
export const SessionOf = sessionsPlugin.local("session-of", {
	version: 1,
	params: { session: SessionId },
	members: { agentThing: AgentThingId },
});

/** No agent thing (`SessionOf`'s none): no thing has the empty id. */
const NO_AGENT_THING = "" as AgentThingId;

/** A caller's answer on a session's agent thing (`SessionAccess`'s). */
type SessionAccessAnswer = { agentThing: AgentThingId; ticks: string[] } | null;

/** Serves `SessionOf` and `SessionAccess` on `host`. */
export function serveSessionAccess(host: FacetHost<P4Principal>): void {
	host.serve(SessionOf, ({ session }, self) => {
		const things = self.get(ThingsStore, {});
		const store = self.get(AgentStore, {});
		// A workspace's kind never changes: the line tells it once it is there (a removed one has none).
		const line = self.liveQuery(things.workspaces.one, { workspace: session }, { first: 1 });
		const row = self.liveQuery(store.agents.ofSession, { session }, { first: 1 });
		return {
			agentThing: self.derive([line, row], ([lines, rows]) =>
				lines.rows[0]?.kind === SessionWorkspace.name
					? (rows.rows[0]?.agentThing ?? NO_AGENT_THING)
					: NO_AGENT_THING,
			),
		};
	});
	host.serve(SessionAccess, ({ session, callerKey: caller }, principal, self) => {
		mayAsk(principal, session, caller);
		const agentThing = self.get(SessionOf, { session }).agentThing;
		const answers = self.get(Gives, { workspace: session, callerKey: caller }).answers;
		// The index keeps an answer's object while it is unchanged: so is this one, and no holder is told anew.
		let last: { readonly from: unknown; readonly answer: SessionAccessAnswer } = { from: undefined, answer: null };
		return {
			answer: self.derive([agentThing, answers], ([id, given]) => {
				const found = id === NO_AGENT_THING ? undefined : given[id];
				// Living in the session itself, of the agent kind: the session's own agent thing, not one from above.
				const answer = found?.kind === AgentKind.name && found.depth === 0 ? found : undefined;
				if (answer !== last.from) {
					last = { from: answer, answer: answer === undefined ? null : { agentThing: id, ticks: answer.ticks } };
				}
				return last.answer;
			}),
		};
	});
}

/**
 * The asking rule (target §9): a person asks only about themselves, worker S only about callers in S, the server
 * about anyone. `caller` (the params' `callerKey`) is trusted admission code's (the route's, a worker object's
 * admission), never input; this is the trust boundary for a principal asking about someone else.
 */
function mayAsk(principal: P4Principal, session: SessionId, caller: CallerKey): void {
	switch (principal.kind) {
		case "server":
			return;
		case "person":
			if (caller === callerKey(principal)) return;
			throw forbidden("sessions: a person asks only about themselves");
		case "worker":
			if (principal.session === session) return;
			throw forbidden("sessions: a session's worker asks only about its own session");
	}
}
