// The agent thing on the server (`thingServer`, target §9, "A is served on the server"): the session's conversations,
// its desired model and location and each conversation's own choices, read from the agent thing's store for whoever is
// let in on it, people and agents alike; reading it never starts the worker. Configure gives the choices' writes, which
// check a model the session's providers offer and a move the machine rule allows (`choice-checks.ts`); a person's move
// is their recent folder there. Its `making` writes A's row at the start location the session's making resolved before
// the one commit of the session and A; its `made`, after that commit, records the make in its maker's recent folders
// (a person's make only) from the make's own values (its input's location, A's `createdAt`); its `deleted` (A went with
// its session, or the session's make was refused after A's `making`) stops the session's worker and deletes what it
// kept, then A's rows.

import { type Caller, type FacetHost, type P4Principal, type PersonId, sessionOf } from "@earendil-works/p4/v1";
import { ServerRuntime, thingServer } from "@earendil-works/p4/v1/server";
import { checkModel, checkMove } from "./choice-checks.ts";
import { AgentKind } from "./contract.ts";
import { AgentStore } from "./store.ts";

/** Serves the agent kind on `host`. */
export function serveAgentThing(host: FacetHost<P4Principal>): void {
	thingServer(host, AgentKind, {
		implement: ({ thing: agentThing, workspace, caller, self }) => {
			const store = self.get(AgentStore, {});
			const runtime = self.registry(ServerRuntime);
			// A's one workspace is its session.
			const session = sessionOf(workspace);
			const row = self.liveQuery(store.agents.one, { agentThing }, { first: 1 });
			return {
				// Read whole, as a screen shows them; followed only while watched.
				conversations: self.list("conversations", [[store.conversations.ofAgentThing, { agentThing }]]).value,
				settings: self.list("settings", [[store.settings.ofAgentThing, { agentThing }]]).value,
				model: self.derive([row], ([{ rows }]) => rows[0]?.model ?? null),
				location: self.derive([row], ([{ rows }]) => rows[0]?.location ?? null),
				setModel: async (args, ctx) => {
					if (args.model !== null) await checkModel(runtime.value.host, session, args.model, ctx);
					return store.setModel({ agentThing, ...args }, ctx);
				},
				moveLocation: async (args, ctx) => {
					if (args.location !== null) await checkMove(session, args.location, caller, ctx);
					return store.moveLocation({ agentThing, ...args, ...personOf(caller) }, ctx);
				},
				setCompaction: (args, ctx) => store.setCompaction({ agentThing, ...args }, ctx),
			};
		},
		making: async ({ thing: agentThing, workspace, input: { model, location, standIn } }, ctx) => {
			await (await ctx.get(AgentStore, {})).insert(
				{
					agentThing,
					session: sessionOf(workspace),
					model,
					location: location.kind === "at" ? location.location : null,
					standIn: standIn ?? "",
				},
				ctx,
			);
		},
		// After the make's commit (a refused make has none), from the make's own values: its maker, the location it
		// started at (its input) and its time (A's `createdAt`), so a move meanwhile or a retry changes nothing.
		made: async ({ thing: agentThing, input: { location }, by }, ctx) => {
			if (by.kind === "person" && location.kind === "at")
				await (await ctx.get(AgentStore, {})).remember(
					{ agentThing, person: by.person, location: location.location },
					ctx,
				);
		},
		deleted: async (agentThing, ctx) => {
			await (await ctx.get(AgentStore, {})).remove({ agentThing }, ctx);
		},
		// Versions 1's and 2's members are the same: only the input changed.
		accepts: { 1: {}, 2: {} },
	});
}

/** The person whose recent folders a move by `caller` writes: theirs when it is a person's, else none. */
function personOf(caller: Caller): { readonly person?: PersonId } {
	return caller.kind === "person" ? { person: caller.person } : {};
}
