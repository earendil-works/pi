// `AgentThings` served (target §9, "Agents, ids and data"): what a session's agent party is given in its session, for
// that session's worker only, what its holding holds. Each thing once, with its kind and the interface its kind
// implements, nearest last (by depth, then id): the order every kind's list of the holding keeps. Followed live from
// the World (`Gives` for the session's agent), so a role row's change, a hiding or a new thing reaches the worker at once.

import { allow, constant, deny, type FacetHost, type P4Principal, type ThingId } from "@earendil-works/p4/v1";
import { callerKey } from "@earendil-works/p4/v1/server";
import { Gives } from "../things/contract.server.ts";
import { AgentThings, type GivenThing } from "./contract.ts";

/** Serves `AgentThings` on `host`. */
export function serveAgentThings(host: FacetHost<P4Principal>): void {
	host.serve(
		AgentThings,
		({ session }, principal, _admitted, self) => {
			const answers = self.get(Gives, { workspace: session, callerKey: callerKey(principal) }).answers;
			return {
				things: self.derive([answers], ([given]) => {
					const things: GivenThing[] = [];
					for (const [thing, answer] of Object.entries(given)) {
						// The session's own answer is its workspace ticks: no thing.
						if (thing === session) continue;
						// A key of the answers (text to `Object.entries`) other than the session's is a thing's id.
						const id = thing as ThingId;
						things.push({ thing: id, kind: answer.kind, implements: answer.implements, depth: answer.depth });
					}
					return things.sort(nearestLast);
				}),
			};
		},
		{
			admit: ({ session }, principal) =>
				constant(
					principal.kind === "worker" && principal.session === session
						? allow({})
						: deny("sessions: a session's own worker only"),
				),
		},
	);
}

/** The holding's order: the farthest first, the nearest last; by id within one depth. */
function nearestLast(a: GivenThing, b: GivenThing): number {
	return b.depth - a.depth || (a.thing < b.thing ? -1 : a.thing > b.thing ? 1 : 0);
}
