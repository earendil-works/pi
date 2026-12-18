// The model tools kind's tools for a session's agents (target §6, §8): `make`, `config` and `switch`, as every agent
// tools kind names them (no `configure`: model tools have no values), given while the switch `manage` is on where the
// kind's thing is in effect (a call checks again, `managedTools`). The tools the switches give come with a thing held
// (`worker.ts`).
// A switch writes in the store's commit (`switchTool`), so a script's switches all hold at once. A make on the
// session's path changes the agent's own tools: everything that can fail is read before the write, and after the commit
// the tool answers where the made one applies from the harness's own give (`given`).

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
	managedTools,
	noPlace,
	type SessionObjects,
	thingTools,
	WORKSPACE_FROM,
} from "@earendil-works/p4/v1/worker/harness";
import { Disabled, ModelSwitch, ModelToolsId, ModelToolsKind } from "./contract.ts";

/** Where a model tools make applies for the agent that made it (see the file's head). */
const Applies = oneOf("in-effect", "overridden", "not-yet", "elsewhere");

/** What the harness's give of a made model tools thing says of it. */
const APPLIES: Readonly<Record<GivenAnswer, Static<typeof Applies>>> = {
	last: "in-effect",
	"not-last": "overridden",
	"not-given": "not-yet",
};

/** Where a model tools thing's id comes from, as the tools' descriptions say it. */
const MODEL_TOOLS_FROM = `\`modelTools\` from ${agentTool(Workspace.name, "things")} or a make's answer`;

/** The model tools kind's tools for the agents, as `thingTools` takes them. */
export const AGENT_TOOLS: KindToolsDeclaration = {
	description:
		"Model tools: `generate_images` (make pictures with an image model) and `classify` (answer questions about " +
		"JSON and images with a classifier/decision model, such as jev), over the image and classifier models of the " +
		"session's model providers, which `models` lists; and the switches that give them (`make`, `config`, `switch`).",
	tools: (objects) => managedTools(objects.here, ModelToolsKind, [make(objects), config(), switchOne()]),
};

/** Gives the session's agents the model tools kind's tools (`self`: the tools plugin's object's). */
export function agentTools(self: FacetSelf): void {
	thingTools(self, ModelToolsKind, AGENT_TOOLS);
}

/** `make`: model tools at a place, from those in effect there, and where they apply for this agent. */
function make({ here, given }: SessionObjects) {
	return defineTool({
		name: "make",
		description:
			`Makes model tools in your session, or in a place (${WORKSPACE_FROM}; one place holds one: if one lives ` +
			"there, switch its tools instead), starting from those in effect there; `disabled` lists the tools switched " +
			"off (`classifiers`, `images`, `manage`: make, config and switch). Answers `{ modelTools, applies }`: `in-effect` (your next request has them), `overridden` (a nearer " +
			"one applies to you), `not-yet` (they apply at a later request, or are hidden in your session) or " +
			`\`elsewhere\` (not on your session's path). ${MAKER_NOTE}`,
		parameters: obj({ workspace: opt(WorkspaceId), disabled: opt(Disabled) }),
		structuredOutputSchema: obj({ modelTools: ModelToolsId, applies: Applies }),
		execute: async ({ workspace, disabled }, _api, context) => {
			// Read before the write, so nothing fails after it: the destination, what is in effect there, the path.
			const made = await chord(async (ctx) => {
				const nearest = await inEffectAt(here, workspace, ModelToolsKind, ctx);
				const from = withTicks(nearest, "read")?.disabled.value ?? [];
				const session = here.info.value.workspace;
				const { located } = await ctx.get(Locate, { ...NOT_ASKED, workspace: session });
				if (located.value.kind !== "ready") throw noPlace(session);
				const onPath = located.value.path.some((row) => row.workspace === (workspace ?? session));
				const input = { disabled: disabled ?? from };
				return {
					modelTools: await makeAsAgents(here, workspace, ModelToolsKind, { name: "Model tools", input }, ctx),
					onPath,
				};
			}, context);
			const applies = made.onPath ? APPLIES[await given(ModelToolsKind, made.modelTools, context)] : "elsewhere";
			return answered({ modelTools: made.modelTools, applies });
		},
	});
}

/** `config`: which tools model tools switch off. */
function config() {
	return defineTool({
		name: "config",
		description: `Reads which switches model tools have off (\`classifiers\`, \`images\`, \`manage\`: make, config and switch) (${MODEL_TOOLS_FROM}).`,
		parameters: obj({ modelTools: ModelToolsId }),
		structuredOutputSchema: obj({ disabled: Disabled }),
		replay: "safe",
		execute: async ({ modelTools }, _api, context) =>
			answered({
				disabled: await chord(
					async (ctx) => (await getThingWith(ModelToolsKind, modelTools, "read", ctx)).disabled.value,
					context,
				),
			}),
	});
}

/** `switch`: one switch (a tool's, or `manage`) switched on or off, the others kept (in the store's commit). */
function switchOne() {
	return defineTool({
		name: "switch",
		description:
			`Switches \`tool\` (\`classifiers\`, \`images\`, or \`manage\`: off, agents there no longer get make, config and switch) on (\`on: true\`) or off in model tools you may edit (${MODEL_TOOLS_FROM}); the other ` +
			"switches stay as they are. Answers `{ disabled }`: the switches off now.",
		parameters: obj({ modelTools: ModelToolsId, tool: ModelSwitch, on: bool() }),
		structuredOutputSchema: obj({ disabled: Disabled }),
		execute: async ({ modelTools, tool, on }, _api, context) =>
			answered({
				disabled: await chord(
					async (ctx) =>
						(await getThingWith(ModelToolsKind, modelTools, "edit", ctx)).switchTool({ tool, on }, ctx),
					context,
				),
			}),
	});
}
