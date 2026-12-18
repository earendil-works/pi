// The coding tools kind's tools for a session's agents (target §6, §8): `make`, `config`, `switch` and `configure`, as
// every agent tools kind names them, given while the switch `manage` is on where the kind's thing is in effect (a call
// checks again, `managedTools`). A switch or a change of values writes in the store's commit, so a script's
// changes all hold at once. A make on the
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
import {
	CODING_CHANGE_FIELDS,
	CodingSwitch,
	CodingToolsId,
	CodingToolsKind,
	CodingValues,
	DEFAULT_MAX_BYTES,
	DEFAULT_MAX_LINES,
	Disabled,
	MaxBytes,
	MaxLines,
} from "./contract.ts";

/** Where a coding tools make applies for the agent that made it (see the file's head). */
const Applies = oneOf("in-effect", "overridden", "not-yet", "elsewhere");

/** What the harness's give of a made coding tools thing says of it. */
const APPLIES: Readonly<Record<GivenAnswer, Static<typeof Applies>>> = {
	last: "in-effect",
	"not-last": "overridden",
	"not-given": "not-yet",
};

/** Where a coding tools thing's id comes from, as the tools' descriptions say it. */
const CODING_TOOLS_FROM = `\`codingTools\` from ${agentTool(Workspace.name, "things")} or a make's answer`;

/** The coding tools kind's tools for the agents, as `thingTools` takes them. */
export const AGENT_TOOLS: KindToolsDeclaration = {
	description:
		"Coding tools: which of read, write, edit and bash the agents at and below their place get, and the most output " +
		"read and bash return.",
	tools: (objects) => managedTools(objects.here, CodingToolsKind, [make(objects), config(), switchOne(), configure()]),
};

/** A coding tools thing's switches and values, as `config` answers them. */
const Config = obj({ disabled: Disabled, maxLines: MaxLines, maxBytes: MaxBytes });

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
			"there, switch or configure it instead), starting from those in effect there; `disabled` lists the switches " +
			"off (tools, and `manage`: make, config, switch and configure), `maxLines` and `maxBytes` the most output read and bash return. Answers " +
			"`{ codingTools, applies }`: `in-effect` (your next request has them), `overridden` (a nearer " +
			"one applies to you), `not-yet` (they apply at a later request, or are hidden in your session) or " +
			`\`elsewhere\` (not on your session's path). ${MAKER_NOTE}`,
		parameters: obj({ workspace: opt(WorkspaceId), disabled: opt(Disabled), ...CODING_CHANGE_FIELDS }),
		structuredOutputSchema: obj({ codingTools: CodingToolsId, applies: Applies }),
		execute: async ({ workspace, disabled, maxLines, maxBytes }, _api, context) => {
			// Read before the write, so nothing fails after it: the destination, what is in effect there, the path.
			const made = await chord(async (ctx) => {
				const from = withTicks(await inEffectAt(here, workspace, CodingToolsKind, ctx), "read");
				const session = here.info.value.workspace;
				const { located } = await ctx.get(Locate, { ...NOT_ASKED, workspace: session });
				if (located.value.kind !== "ready") throw noPlace(session);
				const onPath = located.value.path.some((row) => row.workspace === (workspace ?? session));
				const input = {
					disabled: disabled ?? from?.disabled.value ?? [],
					maxLines: maxLines ?? from?.maxLines.value ?? DEFAULT_MAX_LINES,
					maxBytes: maxBytes ?? from?.maxBytes.value ?? DEFAULT_MAX_BYTES,
				};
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

/** `config`: which tools coding tools switch off, and their values. */
function config() {
	return defineTool({
		name: "config",
		description: `Reads which switches coding tools have off (tools, and \`manage\`: make, config, switch and configure) and the most output read and bash return (${CODING_TOOLS_FROM}).`,
		parameters: obj({ codingTools: CodingToolsId }),
		structuredOutputSchema: Config,
		replay: "safe",
		execute: async ({ codingTools }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const read = await getThingWith(CodingToolsKind, codingTools, "read", ctx);
					return { disabled: read.disabled.value, maxLines: read.maxLines.value, maxBytes: read.maxBytes.value };
				}, context),
			),
	});
}

/** `switch`: one switch (a tool's, or `manage`) switched on or off, the others kept (in the store's commit). */
function switchOne() {
	return defineTool({
		name: "switch",
		description:
			`Switches \`tool\` on (\`on: true\`) or off in coding tools you may edit (${CODING_TOOLS_FROM}): a tool, or ` +
			"`manage` (off: agents there no longer get make, config, switch and configure); the others stay as they are. " +
			"Answers `{ disabled }`: the switches off now.",
		parameters: obj({ codingTools: CodingToolsId, tool: CodingSwitch, on: bool() }),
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

/** `configure`: the values given changed, the others kept (in the store's commit). */
function configure() {
	return defineTool({
		name: "configure",
		description:
			`Changes the values you give of coding tools you may edit (${CODING_TOOLS_FROM}): \`maxLines\` and ` +
			"`maxBytes`, the most output read and bash return (past them, read says where to go on and bash keeps the " +
			"output's end, the whole of it in a file). Answers the values now.",
		parameters: obj({ codingTools: CodingToolsId, ...CODING_CHANGE_FIELDS }),
		structuredOutputSchema: CodingValues,
		execute: async ({ codingTools, ...change }, _api, context) =>
			answered(
				await chord(
					async (ctx) => (await getThingWith(CodingToolsKind, codingTools, "edit", ctx)).configure(change, ctx),
					context,
				),
			),
	});
}
