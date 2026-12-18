// The context tools kind's tools for a session's agents (target §6, §8): `make`, `config`, `switch` and `configure`,
// as every agent tools kind names them, beside the tools the switches give (`search` and `read` in the same namespace,
// `handoff` direct: `worker.ts`), given while the `manage` switch is on where the kind's thing is in effect
// (`managedTools`). A switch or a change of values writes in its value's transaction, so a script's changes all hold at
// once. A make on the session's path changes the agent's own tools: everything that can fail is read before
// the write, and after the commit the tool answers where the made one applies from the harness's own give (`given`).

import {
	agentTool,
	bool,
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
	WORKSPACE_FROM,
} from "@earendil-works/p4/v1/worker/harness";
import {
	CONTEXT_CHANGE_FIELDS,
	ContextSwitch,
	ContextToolsId,
	ContextToolsKind,
	ContextValues,
	DEFAULT_SEARCH_LIMIT,
	Disabled,
	SearchLimit,
} from "./contract.ts";
import { HISTORY_INSTRUCTIONS } from "./history-tools.ts";

/** Where a make applies for the agent that made it (see the file's head). */
const Applies = oneOf("in-effect", "overridden", "not-yet", "elsewhere");

/** What the harness's give of a made context tools thing says of it. */
const APPLIES: Readonly<Record<GivenAnswer, Static<typeof Applies>>> = {
	last: "in-effect",
	"not-last": "overridden",
	"not-given": "not-yet",
};

/** Where a context tools thing's id comes from, as the tools' descriptions say it. */
const CONTEXT_TOOLS_FROM = `\`contextTools\` from ${agentTool(Workspace.name, "things")} or a make's answer`;

/** A context tools thing's switches and values, as `config` answers them. */
const Config = obj({ disabled: Disabled, searchLimit: SearchLimit });

/** The context tools kind's tools for the agents, as `thingTools` takes them. */
export const CONTEXT_TOOLS_DECLARATION: KindToolsDeclaration = {
	description:
		"Context tools: search and read your own conversation's earlier messages (also after a compaction or handoff); " +
		"which of search, read and handoff the agents at and below their place get.",
	instructions: HISTORY_INSTRUCTIONS,
	tools: (objects) =>
		managedTools(objects.here, ContextToolsKind, [make(objects), config(), switchOne(), configure()]),
};

/** `make`: context tools at a place, from those in effect there, and where they apply for this agent. */
function make({ here, given }: SessionObjects) {
	return defineTool({
		name: "make",
		description:
			`Makes context tools in your session, or in a place (${WORKSPACE_FROM}; one place holds one: if one lives ` +
			"there, switch or configure it instead), starting from those in effect there; `disabled` lists the switches " +
			"off (tools, and `manage`: make, config, switch and configure), `searchLimit` the hits a search answers when it asks for no " +
			"number. Answers `{ contextTools, applies }`: `in-effect` (your next request has them), `overridden` (a " +
			"nearer one applies to you), `not-yet` (they apply at a later request, or are hidden in your session) or " +
			`\`elsewhere\` (not on your session's path). ${MAKER_NOTE}`,
		parameters: obj({ workspace: opt(WorkspaceId), disabled: opt(Disabled), searchLimit: opt(SearchLimit) }),
		structuredOutputSchema: obj({ contextTools: ContextToolsId, applies: Applies }),
		execute: async ({ workspace, disabled, searchLimit }, _api, context) => {
			// Read before the write, so nothing fails after it: the destination, what is in effect there, the path.
			const made = await chord(async (ctx) => {
				const nearest = withTicks(await inEffectAt(here, workspace, ContextToolsKind, ctx), "read");
				const session = here.info.value.workspace;
				const { located } = await ctx.get(Locate, { ...NOT_ASKED, workspace: session });
				if (located.value.kind !== "ready") throw noPlace(session);
				const onPath = located.value.path.some((row) => row.workspace === (workspace ?? session));
				const input = {
					disabled: disabled ?? nearest?.disabled.value ?? [],
					searchLimit: searchLimit ?? nearest?.searchLimit.value ?? DEFAULT_SEARCH_LIMIT,
				};
				return {
					contextTools: await makeAsAgents(
						here,
						workspace,
						ContextToolsKind,
						{ name: "Context tools", input },
						ctx,
					),
					onPath,
				};
			}, context);
			const applies = made.onPath ? APPLIES[await given(ContextToolsKind, made.contextTools, context)] : "elsewhere";
			return answered({ contextTools: made.contextTools, applies });
		},
	});
}

/** `config`: which tools context tools switch off, and their values. */
function config() {
	return defineTool({
		name: "config",
		description:
			"Reads which switches context tools have off (tools, and `manage`: make, config, switch and configure) and " +
			"their values " +
			`(${CONTEXT_TOOLS_FROM}).`,
		parameters: obj({ contextTools: ContextToolsId }),
		structuredOutputSchema: Config,
		replay: "safe",
		execute: async ({ contextTools }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const read = await getThingWith(ContextToolsKind, contextTools, "read", ctx);
					return { disabled: read.disabled.value, searchLimit: read.searchLimit.value };
				}, context),
			),
	});
}

/** `switch`: one switch flipped on or off, the others kept (in its value's transaction). */
function switchOne() {
	return defineTool({
		name: "switch",
		description:
			`Switches \`tool\` (\`search\`, \`read\`, \`handoff\`, or \`manage\`: make, config, switch and configure) on ` +
			`(\`on: true\`) or off in context tools you may edit (${CONTEXT_TOOLS_FROM}); the other switches stay as ` +
			"they are. Answers `{ disabled }`: the switches off now.",
		parameters: obj({ contextTools: ContextToolsId, tool: ContextSwitch, on: bool() }),
		structuredOutputSchema: obj({ disabled: Disabled }),
		execute: async ({ contextTools, tool, on }, _api, context) =>
			answered({
				disabled: await chord(
					async (ctx) =>
						(await getThingWith(ContextToolsKind, contextTools, "edit", ctx)).switchTool({ tool, on }, ctx),
					context,
				),
			}),
	});
}

/** `configure`: the values given changed, the others kept (in their value's transaction). */
function configure() {
	return defineTool({
		name: "configure",
		description:
			`Changes the values you give of context tools you may edit (${CONTEXT_TOOLS_FROM}): \`searchLimit\`, the ` +
			"hits a search answers when it asks for no number. Answers the values now.",
		parameters: obj({ contextTools: ContextToolsId, ...CONTEXT_CHANGE_FIELDS }),
		structuredOutputSchema: ContextValues,
		execute: async ({ contextTools, ...change }, _api, context) =>
			answered(
				await chord(
					async (ctx) => (await getThingWith(ContextToolsKind, contextTools, "edit", ctx)).configure(change, ctx),
					context,
				),
			),
	});
}
