// The agent thing on the server (`thingServer`, target §9, "A is served on the server"): the session's conversations
// (the archived subagents apart), its main conversation, its desired model and location and each conversation's own
// choices (a subagent's tools allowlist, which only agents set, and whether it is archived), read from the agent
// thing's store for whoever is let in on it, people and agents alike; reading it never starts the worker. Configure
// gives the choices' writes, which check a model the session's providers offer and a move the machine rule allows,
// placed on its machine (`choice-checks.ts`: the folder as the machine spells it is what is stored); a person's move is
// their recent folder there. Its `making` writes A's row at the start location
// the session's making resolved before the one commit of the session and A; its `made`, after that commit, records the
// make in its maker's recent folders (a person's make only) from the make's own values (its input's location, A's
// `createdAt`); its `deleted` (A went with its session, or the session's make was refused after A's `making`) stops the
// session's worker and deletes what it kept, then A's rows.

import {
	type Caller,
	type FacetHost,
	forbidden,
	type P4Principal,
	type PersonId,
	sessionOf,
} from "@earendil-works/p4/v1";
import { ServerRuntime, thingServer } from "@earendil-works/p4/v1/server";
import { checkModel, placedMove } from "./choice-checks.ts";
import { AgentKind } from "./contract.ts";
import { messages } from "./messages.ts";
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
				archivedConversations: self.list("archivedConversations", [
					[store.conversations.archivedOf, { agentThing }],
				]).value,
				settings: self.list("settings", [[store.settings.ofAgentThing, { agentThing }]]).value,
				model: self.derive([row], ([{ rows }]) => rows[0]?.model ?? null),
				location: self.derive([row], ([{ rows }]) => rows[0]?.location ?? null),
				main: self.derive([row], ([{ rows }]) => rows[0]?.main ?? null),
				setModel: async (args, ctx) => {
					if (args.model !== null) await checkModel(runtime.value.host, session, args.model, ctx);
					return store.setModel({ agentThing, ...args }, ctx);
				},
				moveLocation: async ({ conversation, location }, ctx) => {
					const placed = location === null ? null : await placedMove(session, location, caller, ctx);
					const at = conversation === undefined ? {} : { conversation };
					await store.moveLocation({ agentThing, ...at, location: placed, ...personOf(caller) }, ctx);
					return placed;
				},
				setCompaction: (args, ctx) => store.setCompaction({ agentThing, ...args }, ctx),
				// A subagent's tools are the main agent's to choose: a person (or server code) is refused.
				setTools: (args, ctx) => {
					if (caller.kind !== "agent")
						throw forbidden(`sessions: only the main agent chooses a subagent's tools`, {
							message: messages.message("toolsAgentsOnly"),
						});
					return store.setTools({ agentThing, ...args }, ctx);
				},
				archiveAgent: (args, ctx) => store.archive({ agentThing, ...args }, ctx),
				setMain: (args, ctx) => store.setMain({ agentThing, ...args }, ctx),
				// A subagent is the main agent's to spawn: its first choices checked as each choice's own method checks it.
				addAgent: async (agent, ctx) => {
					if (caller.kind !== "agent")
						throw forbidden("sessions: only the main agent spawns subagents", {
							message: messages.message("spawnAgentsOnly"),
						});
					if (agent.model !== undefined && agent.model !== null)
						await checkModel(runtime.value.host, session, agent.model, ctx);
					const { location, ...rest } = agent;
					const placed =
						location === undefined || location === null
							? location
							: await placedMove(session, location, caller, ctx);
					return store.addAgent(
						{ agentThing, agent: { ...rest, ...(placed === undefined ? {} : { location: placed }) } },
						ctx,
					);
				},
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
		// Versions 1 to 3 have version 4's members but those it added (unread by them); before, only the input changed.
		accepts: { 1: {}, 2: {}, 3: {} },
	});
}

/** The person whose recent folders a move by `caller` writes: theirs when it is a person's, else none. */
function personOf(caller: Caller): { readonly person?: PersonId } {
	return caller.kind === "person" ? { person: caller.person } : {};
}
