// The agent thing on the server (`thingServer`, target §9, "A is served on the server"): the session's agents, its
// desired model and location and each conversation's own choices, read from the agent thing's store for whoever is let
// in on it, people and agents alike; reading it never starts the worker. Configure gives the choices' writes. Its
// `making` writes A's row and makes the session's own folder before the one commit of the session and A; its `deleted`
// (A went with its session, or the session's make was refused after A's `making`) stops the session's worker and
// deletes what it kept, then A's rows.

import type { FacetHost, P4Principal, Watchable } from "@earendil-works/p4/v1";
import { thingServer } from "@earendil-works/p4/v1/server";
import { AgentKind, type ConversationSetting, type LocationOrNull, type ModelChoiceOrNull } from "./contract.ts";
import { AgentStore, WHOLE } from "./store.ts";

/** Serves the agent kind on `host`. */
export function serveAgentThing(host: FacetHost<P4Principal>): void {
	thingServer(host, AgentKind, {
		implement: ({ thing, self }) => {
			const store = self.get(AgentStore, {});
			const row = self.liveQuery(store.agents.one, { agent: thing }, { first: 1 });
			const chosen = self.liveQuery(store.settings.of, { agent: thing }, WHOLE);
			return {
				// The main conversation and the subagents, newest first, whole: followed only while watched.
				agents: self.list("agents", [[store.conversations.of, { agent: thing }]], WHOLE).value,
				model: self.derive([row], ([{ rows }]) => rows[0]?.model ?? null) as Watchable<ModelChoiceOrNull>,
				location: self.derive([row], ([{ rows }]) => rows[0]?.location ?? null) as Watchable<LocationOrNull>,
				settings: self.derive([chosen], ([{ rows }]) => rows) as Watchable<ConversationSetting[]>,
				setModel: ({ conversation, model }, ctx) =>
					store.setModel({ agent: thing, model, ...(conversation === undefined ? {} : { conversation }) }, ctx),
				moveLocation: ({ conversation, location }, ctx) =>
					store.moveLocation(
						{ agent: thing, location, ...(conversation === undefined ? {} : { conversation }) },
						ctx,
					),
				setCompaction: ({ conversation, compaction }, ctx) =>
					store.setCompaction({ agent: thing, conversation, compaction }, ctx),
			};
		},
		making: async ({ thing, workspace, input }, ctx) => {
			await (await ctx.get(AgentStore, {})).insert({ agent: thing, session: workspace, ...input }, ctx);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(AgentStore, {})).remove({ agent: thing }, ctx);
		},
	});
}
