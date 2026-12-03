// The agent thing on the server (`thingServer`, target §9, "A is served on the server"): the session's conversations,
// its desired model and location and each conversation's own choices, read from the agent thing's store for whoever is
// let in on it, people and agents alike; reading it never starts the worker. Configure gives the choices' writes, which
// check a model the session's providers offer and a move the machine rule allows (`choice-checks.ts`). Its `making`
// writes A's row and makes the session's own folder before the one commit of the session and A; its `deleted` (A went
// with its session, or the session's make was refused after A's `making`) stops the session's worker and deletes what
// it kept, then A's rows.

import type { FacetHost, P4Principal } from "@earendil-works/p4/v1";
import { ServerRuntime, thingServer } from "@earendil-works/p4/v1/server";
import { checkModel, checkMove } from "./choice-checks.ts";
import { AgentKind } from "./contract.ts";
import { AgentStore, WHOLE } from "./store.ts";

/** Serves the agent kind on `host`. */
export function serveAgentThing(host: FacetHost<P4Principal>): void {
	thingServer(host, AgentKind, {
		implement: ({ thing, workspace, caller, self }) => {
			const store = self.get(AgentStore, {});
			const runtime = self.registry(ServerRuntime);
			const row = self.liveQuery(store.agents.one, { agent: thing }, { first: 1 });
			const chosen = self.liveQuery(store.settings.of, { agent: thing }, WHOLE);
			return {
				// The main conversation and the subagents, newest first, whole: followed only while watched.
				conversations: self.list("conversations", [[store.conversations.of, { agent: thing }]], WHOLE).value,
				model: self.derive([row], ([{ rows }]) => rows[0]?.model ?? null),
				location: self.derive([row], ([{ rows }]) => rows[0]?.location ?? null),
				settings: self.derive([chosen], ([{ rows }]) => rows),
				setModel: async (args, ctx) => {
					if (args.model !== null) await checkModel(runtime.value.host, workspace, args.model, ctx);
					return store.setModel({ agent: thing, ...args }, ctx);
				},
				moveLocation: async (args, ctx) => {
					if (args.location !== null) await checkMove(workspace, args.location, caller, ctx);
					return store.moveLocation({ agent: thing, ...args }, ctx);
				},
				setCompaction: (args, ctx) => store.setCompaction({ agent: thing, ...args }, ctx),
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
