// `SessionAccess` served (target §9, "Reaching the worker"): a caller's answer on a session's agent thing, held by the
// base's route to session workers per caller before it starts or reaches a worker.
// A session is found once for all its callers (`SessionOf`). It reads only the World and the stores: it never wakes a
// worker. An archived or removed session gives nobody anything, so it answers `null` for everyone. The people's page
// objects of a session (who is here, a conversation's choice) admit by that answer (`admitLetIn`).

import {
	type Admission,
	type AdmitSelf,
	allow,
	type CallerKey,
	constant,
	deny,
	type FacetHost,
	forbidden,
	type PiRoamPrincipal,
	SessionId,
	type Watchable,
} from "@earendil-works/pi-roam/v1";
import { callerKey, Gives, SessionAccess, WorkspaceKindOf } from "@earendil-works/pi-roam/v1/server";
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
export function serveSessionAccess(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(SessionOf, ({ session }, self) => {
		const kind = self.get(WorkspaceKindOf, { workspace: session }).kind;
		const store = self.get(AgentStore, {});
		const row = self.liveQuery(store.desired.ofSession, { session }, { first: 1 });
		return {
			agentThing: self.derive([kind, row], ([of, rows]) =>
				of === SessionWorkspace.name ? (rows.rows[0]?.agentThing ?? NO_AGENT_THING) : NO_AGENT_THING,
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
function mayAsk(principal: PiRoamPrincipal, session: SessionId, caller: CallerKey): void {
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

/**
 * Admits a person let in on session `session`'s agent thing (its `SessionAccess` answer, live: a person losing it is
 * refused at once) and the server; never a worker: what people's pages hold of a session (who is here, a
 * conversation's choice).
 */
export function admitLetIn(
	{ session }: { readonly session: SessionId },
	principal: PiRoamPrincipal,
	self: AdmitSelf,
): Watchable<Admission<Record<string, never>>> {
	switch (principal.kind) {
		case "server":
			return constant(LET_IN);
		case "worker":
			return constant(NOT_LET_IN);
		case "person": {
			const { answer } = self.get(SessionAccess, { session, callerKey: callerKey(principal) });
			return self.derive([answer], ([given]) => (given === null ? NOT_LET_IN : LET_IN));
		}
	}
}

const LET_IN: Admission<Record<string, never>> = allow({});

const NOT_LET_IN: Admission<never> = deny("sessions: no access to this session");
