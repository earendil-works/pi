// `ConversationChoice { session, conversation }` served (target §18, `SessionComposer`): one conversation's model
// choice, its subagent's name and whether it is archived, from the agent thing's store by key (its own choice, the
// session's desired row, its reported row), so a composer reads its conversation alone and no list of the session's.
// The session's agent thing is found as `SessionAccess` finds it (`SessionOf`); admitted as A's state is, to anyone let
// in on it.

import {
	type Admission,
	type Admit,
	allow,
	constant,
	deny,
	type FacetHost,
	type P4Principal,
} from "@earendil-works/p4/v1";
import { callerKey, SessionAccess } from "@earendil-works/p4/v1/server";
import { ConversationChoice } from "./contract.ts";
import { SessionOf } from "./session-access.ts";
import { AgentStore } from "./store.ts";

/** Serves `ConversationChoice` on `host`. */
export function serveConversationChoice(host: FacetHost<P4Principal>): void {
	host.serve(
		ConversationChoice,
		({ session, conversation }, _principal, _admitted, self) => {
			const store = self.get(AgentStore, {});
			const keyed = self.derive([self.get(SessionOf, { session }).agentThing], ([agentThing]) => ({
				agentThing,
				conversation,
			}));
			const desired = self.liveQuery(
				store.desired.one,
				self.derive([keyed], ([{ agentThing }]) => ({ agentThing })),
				{ first: 1 },
			);
			const own = self.liveQuery(store.settings.one, keyed, { first: 1 });
			const reported = self.liveQuery(store.reported.one, keyed, { first: 1 });
			return {
				// Its own choice, else what it follows: the session's model for the main conversation, a subagent's reported
				// model for another (`null`: none yet).
				model: self.derive(
					[own, desired, reported],
					([
						{
							rows: [choice],
						},
						{
							rows: [row],
						},
						{
							rows: [seen],
						},
					]) => {
						if (choice?.model !== undefined) return choice.model;
						if (row !== undefined && row.main === conversation) return row.model;
						return seen?.model ?? null;
					},
				),
				name: self.derive(
					[own],
					([
						{
							rows: [choice],
						},
					]) => choice?.name ?? null,
				),
				archived: self.derive(
					[reported],
					([
						{
							rows: [seen],
						},
					]) => seen?.archived === true,
				),
			};
		},
		{ admit: admitted },
	);
}

/** Who may hold it: a person let in on the session's agent thing (live), the session's own worker, the server. */
const admitted: Admit<typeof ConversationChoice, P4Principal> = ({ session }, principal, self) => {
	switch (principal.kind) {
		case "server":
			return constant(LET_IN);
		case "worker":
			return constant(principal.session === session ? LET_IN : NOT_LET_IN);
		case "person": {
			const { answer } = self.get(SessionAccess, { session, callerKey: callerKey(principal) });
			return self.derive([answer], ([given]) => (given === null ? NOT_LET_IN : LET_IN));
		}
	}
};

const LET_IN: Admission<Record<string, never>> = allow({});

const NOT_LET_IN: Admission<never> = deny("sessions: no access to this session");
