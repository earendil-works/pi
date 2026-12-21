// The agent thing on the server (`thingServer`, target §9): the session's conversations, its subagents (archived and
// not), model, location and choices. The main conversation's model and location are the session's default too.
// Reading it never starts the worker. A subagent's tools allowlist only agents set. A move stores the folder as the
// machine spells it. Its `deleted` also runs when the session's make was refused after A's `making`: it stops the
// session's worker and deletes what it kept, runs the plugins' cleanup, then deletes A's rows.

import {
	type Caller,
	type FacetHost,
	type ListOf,
	type PersonId,
	type PiRoamPrincipal,
	sessionOf,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, thingServer } from "@earendil-works/pi-roam/v1/server";
import { checkModel, placedMove } from "./choice-checks.ts";
import { AgentKind, type ConversationInfo, type SubagentRow } from "./contract.ts";
import { FactsPublisher } from "./facts.ts";
import { withPlacedLocation } from "./placed-fields.ts";
import { AgentStore } from "./store.ts";

/** Serves the agent kind on `host`. */
export function serveAgentThing(host: FacetHost<PiRoamPrincipal>): void {
	thingServer(host, AgentKind, {
		implement: ({ thing: agentThing, workspace, caller, self }) => {
			const store = self.get(AgentStore, {});
			const facts = self.get(FactsPublisher, {});
			const runtime = self.registry(ServerRuntime);
			// A's one workspace is its session.
			const session = sessionOf(workspace);
			// The desired columns alone: a report (the observed ones) runs it not again.
			const row = self.liveQuery(store.desired.one, { agentThing }, { first: 1 });
			return {
				// Read whole, as a screen shows them; followed only while watched.
				conversations: self.list("conversations", [[store.conversations.ofAgentThing, { agentThing }]]).value,
				subagents: self.list("subagents", [[store.subagents.of, { agentThing, archived: false }]]).value,
				archivedSubagents: self.list("archivedSubagents", [[store.subagents.of, { agentThing, archived: true }]])
					.value,
				settings: self.list("settings", [[store.settings.ofAgentThing, { agentThing }]]).value,
				model: self.derive([row], ([{ rows }]) => rows[0]?.model ?? null),
				location: self.derive([row], ([{ rows }]) => rows[0]?.location ?? null),
				main: self.derive([row], ([{ rows }]) => rows[0]?.main ?? null),
				setModel: async (args, ctx) => {
					if (args.model !== null) await checkModel(runtime.value.host, session, args.model, ctx);
					return store.setModel({ agentThing, ...args }, ctx);
				},
				// Placed once: every write of the move stores the same spelling.
				moveLocation: async ({ location, ...at }, ctx) => {
					const placed = location === null ? null : await placedMove(session, location, caller, ctx);
					await store.moveLocation({ agentThing, ...at, location: placed, ...personOf(caller) }, ctx);
					return placed;
				},
				setCompaction: (args, ctx) => store.setCompaction({ agentThing, ...args }, ctx),
				// Spawn's, the agents' only: a subagent's tools are the main agent's to choose.
				setTools: (args, ctx) => store.setTools({ agentThing, ...args }, ctx),
				archiveAgent: (args, ctx) => store.archive({ agentThing, ...args }, ctx),
				// The session's summary names its main conversation: published with it, as a report's change is.
				setMain: async (args, ctx) => {
					await store.setMain({ agentThing, ...args }, ctx);
					await facts.publish({ session }, ctx);
					return null;
				},
				// Spawn's, the agents' only: its first choices checked as each choice's own method checks it.
				addAgent: async (agent, ctx) => {
					if (agent.model !== undefined && agent.model !== null)
						await checkModel(runtime.value.host, session, agent.model, ctx);
					const placed = await withPlacedLocation(agent, (location) => placedMove(session, location, caller, ctx));
					return store.addAgent({ agentThing, agent: placed }, ctx);
				},
			};
		},
		making: async ({ thing: agentThing, workspace, input: { model, location, standIn } }, ctx) => {
			await (await ctx.get(AgentStore, {})).insert(
				{
					agentThing,
					session: sessionOf(workspace),
					model,
					location: location.kind === "nowhere" ? null : location.location,
					standIn: standIn ?? "",
				},
				ctx,
			);
		},
		// After the make's commit (a refused make has none), from the make's own values: its maker, the location it
		// started at (its input) and its time (A's `createdAt`), so a move meanwhile or a retry changes nothing. A
		// scratch folder is no recent folder: it serves this session alone.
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
		// Versions 1 to 3 and 5 have this version's members but those added since (unread by them); among them only the
		// input differs. Version 4's archived conversations are the archived subagents, without whether one was forked.
		accepts: {
			1: {},
			2: {},
			3: {},
			4: { state: { archivedConversations: ({ archivedSubagents }) => archivedConversationsOf(archivedSubagents) } },
			5: {},
		},
	});
}

/** Each `archivedSubagents` value's mapping for version 4, held only as long as the value is. */
const ARCHIVED_V4 = new WeakMap<ListOf<SubagentRow>, ListOf<ConversationInfo>>();

/**
 * Version 4's archived conversations made of a value of `archivedSubagents`: the rows without `forked`, made once per
 * value (the mapping gets A's whole state at each change, a main conversation's report too, and keeps the list then).
 */
function archivedConversationsOf(list: ListOf<SubagentRow>): ListOf<ConversationInfo> {
	let mapped = ARCHIVED_V4.get(list);
	if (mapped === undefined) {
		mapped = { rows: list.rows.map(({ forked: _forked, ...row }) => row), moreAfter: list.moreAfter };
		ARCHIVED_V4.set(list, mapped);
	}
	return mapped;
}

/** The person whose recent folders a move by `caller` writes: theirs when it is a person's, else none. */
function personOf(caller: Caller): { readonly person?: PersonId } {
	return caller.kind === "person" ? { person: caller.person } : {};
}
