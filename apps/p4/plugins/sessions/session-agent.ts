// `SessionAgent` served (target §9, "Reaching the worker"): a caller's answer on a session's agent thing, the contract
// the base declares and its route to session workers holds per caller before it starts or reaches a worker. A session
// S is found once for all its callers (`SessionOf`: S a `sessions.session`, and its agent thing A by the store's keyed
// read), and each caller's answer is `Gives { S, caller }`'s on A (linked in S, of the agent kind), with every tick its
// ticks give (the things layer's answers carry their closure). It reads only the World and the stores: it never wakes
// a worker. An archived or removed session gives nobody anything, so it answers `null` for everyone.

import {
	type FacetHost,
	forbidden,
	local,
	type P4Principal,
	str,
	type Watchable,
} from "@earendil-works/p4/v1";
import { callerKey, SessionAgent } from "@earendil-works/p4/v1/server";
import { Gives, ThingsStore } from "../things/contract.server.ts";
import { AgentKind, SessionWorkspace } from "./contract.ts";
import { AgentStore } from "./store.ts";

/**
 * Session `session`'s agent thing for the server's own code: its id while `session` is a session with one (`""`:
 * none: no workspace of the session kind, or no agent thing yet). One per session, shared by its callers' answers.
 */
export const SessionOf = local("sessions.session-of", {
	version: 1,
	params: { session: str() },
	members: { agent: str() },
});

/** A caller's answer on a session's agent thing (`SessionAgent`'s). */
type AgentAnswer = { agent: string; ticks: string[] } | null;

/** Serves `SessionOf` and `SessionAgent` on `host`. */
export function serveSessionAgent(host: FacetHost<P4Principal>): void {
	host.serve(SessionOf, ({ session }, self) => {
		const things = self.get(ThingsStore, {});
		const store = self.get(AgentStore, {});
		// A workspace's kind never changes: the line tells it once it is there (a removed one has none).
		const line = self.liveQuery(things.workspaces.one, { workspace: session }, { first: 1 });
		const row = self.liveQuery(store.agents.ofSession, { session }, { first: 1 });
		return {
			agent: self.derive([line, row], ([lines, rows]) =>
				lines.rows[0]?.kind === SessionWorkspace.name ? (rows.rows[0]?.agent ?? "") : "",
			),
		};
	});
	host.serve(SessionAgent, ({ session, caller }, principal, self) => {
		mayAsk(principal, session, caller);
		const agent = self.get(SessionOf, { session }).agent;
		const answers = self.get(Gives, { workspace: session, caller }).answers;
		// The index keeps an answer's object while it is unchanged: so is this one, and no holder is told anew.
		let last: { readonly from: unknown; readonly answer: AgentAnswer } = { from: undefined, answer: null };
		return {
			answer: self.derive([agent, answers], ([id, given]) => {
				const found = id === "" ? undefined : given[id];
				// Linked in the session itself, of the agent kind: the session's own agent thing, not one from above.
				const answer = found?.kind === AgentKind.name && found.depth === 0 ? found : undefined;
				if (answer !== last.from) {
					last = { from: answer, answer: answer === undefined ? null : { agent: id, ticks: answer.ticks } };
				}
				return last.answer;
			}) as Watchable<AgentAnswer>,
		};
	});
}

/**
 * The asking rule (target §9): a person asks only about themselves, worker S only about callers in S, the server
 * about anyone. `caller` is trusted admission code's (the route's, a worker object's admission), never input; this is
 * the trust boundary for a principal asking about someone else.
 */
function mayAsk(principal: P4Principal, session: string, caller: string): void {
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
