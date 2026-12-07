// The coding tools kind's tools for a session's agents (target §6, §8): coding tools are a shaping kind (the part in
// `worker.ts` gives the agent Durable's tools of the nearest), and also an acting one: `make` makes an Override here
// (Admin there for agents), `read` reads which tools one switches off, `switch` switches one (Edit: an agent's only
// at Admin), in the store's commit (`switchTool`), so a script's switches at once all hold. A make on the session's
// path changes the agent's own tools: everything that can fail is read before the write (a path that can't be read
// fails the call), and after the commit the tool answers the committed id with where it applies, from the harness's
// own give (`given`): in effect for the next request, overridden by a nearer one, not yet (the bound passed, or a
// quiet session hides it), or elsewhere (off the session's path: no wait).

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
import {
	answered,
	chord,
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
} from "@earendil-works/p4/v1/worker";
import { CodingTool, CodingToolsId, CodingToolsKind, Disabled } from "./contract.ts";

/** Where a coding tools make applies for the agent that made it (see the file's head). */
const Applies = oneOf("in-effect", "overridden", "not-yet", "elsewhere");

/** What the harness's give of a made coding tools thing says of it. */
const APPLIES: Readonly<Record<GivenAnswer, Static<typeof Applies>>> = {
	last: "in-effect",
	"not-last": "overridden",
	"not-given": "not-yet",
};

/** Where a workspace's id comes from, as the make's description says it. */
const WORKSPACE_FROM = `\`workspace\` from ${agentTool(Workspace.name, "workspaces")}`;

/** Where a coding tools thing's id comes from, as the tools' descriptions say it. */
const CODING_TOOLS_FROM = `\`codingTools\` from ${agentTool(Workspace.name, "things")} or a make's answer`;

/** The coding tools kind's tools for the agents, as `thingTools` takes them. */
export const AGENT_TOOLS: KindToolsDeclaration = {
	description: "Coding tools: which of read, write, edit and bash the agents at and below their place get.",
	tools: (objects) => [make(objects), read(), switchOne()],
};

/** Gives the session's agents the coding tools kind's tools (`self`: the tools plugin's object's). */
export function agentTools(self: FacetSelf): void {
	thingTools(self, CodingToolsKind, AGENT_TOOLS);
}

/** `make`: coding tools at a place, from those in effect there, and where they apply for this agent. */
function make({ here, given }: SessionObjects) {
	return defineTool({
		name: "make",
		description:
			`Makes coding tools in your session, or in a place (${WORKSPACE_FROM}; one place holds one: if one lives ` +
			"there, switch its tools instead), starting from those in effect there; `disabled` lists the tools switched " +
			"off. Answers `{ codingTools, applies }`: `in-effect` (your next request has them), `overridden` (a nearer " +
			"one applies to you), `not-yet` (they apply at a later request, or are hidden in your session) or " +
			`\`elsewhere\` (not on your session's path). ${MAKER_NOTE}`,
		parameters: obj({ workspace: opt(WorkspaceId), disabled: opt(Disabled) }),
		structuredOutputSchema: obj({ codingTools: CodingToolsId, applies: Applies }),
		execute: async ({ workspace, disabled }, _api, context) => {
			// Read before the write, so nothing fails after it: the destination, what is in effect there, the path.
			const made = await chord(async (ctx) => {
				const nearest = await inEffectAt(here, workspace, CodingToolsKind, ctx);
				const from = withTicks(nearest, "read")?.disabled.value ?? [];
				const session = here.info.value.workspace;
				const { located } = await ctx.get(Locate, { ...NOT_ASKED, workspace: session });
				if (located.value.kind !== "ready") throw noPlace(session);
				const onPath = located.value.path.some((row) => row.workspace === (workspace ?? session));
				const input = { disabled: disabled ?? from };
				return {
					codingTools: await makeAsAgents(here, workspace, CodingToolsKind, { name: "Coding tools", input }, ctx),
					onPath,
				};
			}, context);
			const applies = made.onPath ? APPLIES[await given(CodingToolsKind, made.codingTools, context)] : "elsewhere";
			return answered({ codingTools: made.codingTools, applies });
		},
	});
}

/** `read`: which tools coding tools switch off. */
function read() {
	return defineTool({
		name: "read",
		description: `Reads which tools coding tools switch off (${CODING_TOOLS_FROM}).`,
		parameters: obj({ codingTools: CodingToolsId }),
		structuredOutputSchema: obj({ disabled: Disabled }),
		replay: "safe",
		execute: async ({ codingTools }, _api, context) =>
			answered({
				disabled: await chord(
					async (ctx) => (await getThingWith(CodingToolsKind, codingTools, "read", ctx)).disabled.value,
					context,
				),
			}),
	});
}

/** `switch`: one tool switched on or off, the others kept (in the store's commit). */
function switchOne() {
	return defineTool({
		name: "switch",
		description:
			`Switches \`tool\` on (\`on: true\`) or off in coding tools you may edit (${CODING_TOOLS_FROM}); the other ` +
			"tools stay as they are. Answers `{ disabled }`: the tools switched off now.",
		parameters: obj({ codingTools: CodingToolsId, tool: CodingTool, on: bool() }),
		structuredOutputSchema: obj({ disabled: Disabled }),
		execute: async ({ codingTools, tool, on }, _api, context) =>
			answered({
				disabled: await chord(
					async (ctx) =>
						(await getThingWith(CodingToolsKind, codingTools, "edit", ctx)).switchTool({ tool, on }, ctx),
					context,
				),
			}),
	});
}
