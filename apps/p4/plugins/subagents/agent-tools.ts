// The subagent tools kind's tools for a session's agents (target §6, §8): make one at a place, read its switch,
// switch it. A make on the session's path changes the agent's own tools: everything that can fail is read before the
// write, and after the commit the tool answers where the made one applies from the harness's own give (`given`).

import {
	agentTool,
	bool,
	type FacetSelf,
	Locate,
	NOT_ASKED,
	obj,
	oneOf,
	opt,
	type Static,
	Workspace,
	WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import { chord } from "@earendil-works/p4/v1/worker";
import {
	answered,
	defineTool,
	type GivenAnswer,
	getThingWith,
	inEffectAt,
	type KindToolsDeclaration,
	MAKER_NOTE,
	makeAsAgents,
	noPlace,
	type SessionObjects,
	thingTools,
	WORKSPACE_FROM,
} from "@earendil-works/p4/v1/worker/harness";
import { SubagentToolsId, SubagentToolsKind } from "./contract.ts";

/** Where a subagent tools make applies for the agent that made it (see the file's head). */
const Applies = oneOf("in-effect", "overridden", "not-yet", "elsewhere");

/** What the harness's give of a made subagent tools thing says of it. */
const APPLIES: Readonly<Record<GivenAnswer, Static<typeof Applies>>> = {
	last: "in-effect",
	"not-last": "overridden",
	"not-given": "not-yet",
};

/** Where a subagent tools thing's id comes from, as the tools' descriptions say it. */
const SUBAGENT_TOOLS_FROM = `\`subagentTools\` from ${agentTool(Workspace.name, "things")} or a make's answer`;

/** The subagent tools kind's tools for the agents, as `thingTools` takes them. */
const AGENT_TOOLS: KindToolsDeclaration = {
	description: "Subagents: whether the agents at and below their place get the `subagent` tool.",
	tools: (objects) => [make(objects), read(), switchOne()],
};

/** Gives the session's agents the subagent tools kind's tools (`self`: the subagents plugin's object's). */
export function agentTools(self: FacetSelf): void {
	thingTools(self, SubagentToolsKind, AGENT_TOOLS);
}

/** `make`: subagent tools at a place, switched as those in effect there unless `enabled` says, and where they apply. */
function make({ here, given }: SessionObjects) {
	return defineTool({
		name: "make",
		description:
			`Makes subagent tools in your session, or in a place (${WORKSPACE_FROM}; one place holds one: if one lives ` +
			"there, switch it instead), switched on or off as those in effect there unless `enabled` says. Answers " +
			"`{ subagentTools, applies }`: `in-effect` (your next request follows its switch), `overridden` (a nearer one " +
			"applies to you), `not-yet` (it applies at a later request, or is hidden in your session) or `elsewhere` (not " +
			`on your session's path). ${MAKER_NOTE}`,
		parameters: obj({ workspace: opt(WorkspaceId), enabled: opt(bool()) }),
		structuredOutputSchema: obj({ subagentTools: SubagentToolsId, applies: Applies }),
		execute: async ({ workspace, enabled }, _api, context) => {
			// Read before the write, so nothing fails after it: the destination, what is in effect there, the path.
			const made = await chord(async (ctx) => {
				const nearest = await inEffectAt(here, workspace, SubagentToolsKind, ctx);
				const from = withTicks(nearest, "read")?.enabled.value ?? true;
				const session = here.info.value.workspace;
				const { located } = await ctx.get(Locate, { ...NOT_ASKED, workspace: session });
				if (located.value.kind !== "ready") throw noPlace(session);
				const onPath = located.value.path.some((row) => row.workspace === (workspace ?? session));
				const input = { enabled: enabled ?? from };
				return {
					subagentTools: await makeAsAgents(here, workspace, SubagentToolsKind, { name: "Subagents", input }, ctx),
					onPath,
				};
			}, context);
			const applies = made.onPath
				? APPLIES[await given(SubagentToolsKind, made.subagentTools, context)]
				: "elsewhere";
			return answered({ subagentTools: made.subagentTools, applies });
		},
	});
}

/** `read`: whether subagent tools are switched on. */
function read() {
	return defineTool({
		name: "read",
		description: `Reads whether subagent tools are switched on (${SUBAGENT_TOOLS_FROM}).`,
		parameters: obj({ subagentTools: SubagentToolsId }),
		structuredOutputSchema: obj({ enabled: bool() }),
		replay: "safe",
		execute: async ({ subagentTools }, _api, context) =>
			answered({
				enabled: await chord(
					async (ctx) => (await getThingWith(SubagentToolsKind, subagentTools, "read", ctx)).enabled.value,
					context,
				),
			}),
	});
}

/** `switch`: subagent tools switched on or off. */
function switchOne() {
	return defineTool({
		name: "switch",
		description:
			`Switches subagent tools you may edit (${SUBAGENT_TOOLS_FROM}) on (\`on: true\`) or off. Answers ` +
			"`{ enabled }`: whether they are on now.",
		parameters: obj({ subagentTools: SubagentToolsId, on: bool() }),
		structuredOutputSchema: obj({ enabled: bool() }),
		execute: async ({ subagentTools, on }, _api, context) => {
			await chord(
				async (ctx) =>
					(await getThingWith(SubagentToolsKind, subagentTools, "edit", ctx)).set({ enabled: on }, ctx),
				context,
			);
			return answered({ enabled: on });
		},
	});
}
