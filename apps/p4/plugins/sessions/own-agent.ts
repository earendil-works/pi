// `OwnAgent` served (target §9, "A is served on the server"): a session's worker's object on the server, admitted for
// that worker only and only while the session is a workspace of the World (archived or removed it is denied, which is
// how the worker learns its session's work ended: section "Archived"). It gives the settings the worker's agents follow
// (the agent thing's desired values and each conversation's own choices, live) and takes the worker's reports: the
// store applies one through the fence with the worker's incarnation (Chord's, never the report's); once applied, the
// session's facts are published (`facts.ts`: only when the World shows others) and the waker is told of the wake it
// committed (`waker.ts`: one behind its cursor is due at once), both before the report is answered.

import {
	type Admission,
	type AdmitSelf,
	allow,
	constant,
	deny,
	type FacetHost,
	type P4Principal,
	type Watchable,
} from "@earendil-works/p4/v1";
import { Gives } from "../things/contract.server.ts";
import { type FollowedSettings, OwnAgent } from "./contract.ts";
import { SessionFacts } from "./facts.ts";
import { messages } from "./messages.ts";
import { AgentStore, WHOLE } from "./store.ts";
import { Waker } from "./waker.ts";

/** Serves `OwnAgent` on `host`. */
export function serveOwnAgent(host: FacetHost<P4Principal>): void {
	host.serve(
		OwnAgent,
		({ session }, _principal, _admitted, self) => {
			const store = self.get(AgentStore, {});
			const facts = self.get(SessionFacts, {});
			const waker = self.get(Waker, {});
			const row = self.liveQuery(store.agents.ofSession, { session }, { first: 1 });
			// No agent thing has the empty id: while A's row isn't there, the choices read are none.
			const agent = self.derive([row], ([{ rows }]) => ({ agent: rows[0]?.agent ?? "" }));
			const chosen = self.liveQuery(store.settings.of, agent, WHOLE);
			return {
				settings: self.derive([row, chosen], ([{ rows }, { rows: conversations }]): FollowedSettings | null => {
					const [own] = rows;
					return own === undefined ? null : { model: own.model, location: own.location, conversations };
				}),
				report: async (report, ctx) => {
					const answer = await store.report({ session, incarnation: ctx.incarnation, report }, ctx);
					if (answer !== "applied") return answer;
					await facts.publish({ session }, ctx);
					if (report.wakeAt !== undefined && report.wakeAt !== null && report.wakeAt > 0) {
						await waker.reported({ session, wakeAt: report.wakeAt }, ctx);
					}
					return answer;
				},
			};
		},
		{ admit: admitOwnAgent },
	);
}

/** The denial of a worker whose session is no workspace of the World now (archived or removed). */
const ENDED = deny("sessions: this session's work ended", messages.message("workEnded"));

/**
 * `OwnAgent`'s admission: session `session`'s own worker, while the session is live in the World (what it gives the
 * server: everything there, nothing at an archived or removed workspace).
 */
function admitOwnAgent(
	{ session }: { readonly session: string },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<Record<never, never>>> {
	if (principal.kind !== "worker" || principal.session !== session) {
		return constant(deny("sessions: a session's own worker only"));
	}
	const live = self.get(Gives, { workspace: session, caller: "server" }).answers;
	return self.derive([live], ([answers]) => (answers[session] === undefined ? ENDED : allow({})));
}
