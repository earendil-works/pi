// The subagent tools kind's tools for a session's agents (target §6, §8): make one at a place, read its switches
// (`config`), switch the subagent tools or `manage`. Given only while `manage` is on where the kind's thing is in
// effect (`managedTools`; the part withholds them, `worker.ts`). A make on the session's path changes the agent's own
// tools: everything that can fail is read before the write, and after the commit the tool answers where the made one
// applies from the harness's own give (`given`).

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
import { MANAGE } from "@earendil-works/p4/v1/harness";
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
import { SubagentToolsDisabled, SubagentToolsId, SubagentToolsKind } from "./contract.ts";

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

/** What `disabled` holds, as the tools' descriptions say it. */
const DISABLED_IS =
	"`disabled` lists the switches off besides `enabled`: `manage` while the agents may not manage subagent tools " +
	"(these tools withheld)";

/** What `config` and `switch` answer: the switch and the switches off besides it. */
const Switches = obj({ enabled: bool(), disabled: SubagentToolsDisabled });

/**
 * The subagent tools kind's tools for the agents, as `thingTools` takes them: each only while `manage` is on. Its
 * namespace's line and instructions are the subagent tools' too (`tool.ts`, given by the part beside these): the
 * instructions stay within code mode's 400 characters, so `api()` shows them with the tools.
 */
const AGENT_TOOLS: KindToolsDeclaration = {
	description:
		"Subagents: other agents of this session you spawn, message and wait on; for work that clearly splits, or when asked.",
	instructions:
		"Without wait, a call answers at once and the subagent's answer reaches you later as a message: finish the " +
		"script and end your turn; never poll with answer or list. wait: true (spawn, send) or once: true (spawn, then " +
		"archived) makes the call resolve with the answer ({ text }, { result } with a schema, { error }) for a script " +
		"that needs it, as in a Promise.all fan-out.",
	tools: (objects) => managedTools(objects.here, SubagentToolsKind, [make(objects), config(), switchOne()]),
};

/** Gives the session's agents the subagent tools kind's tools (`self`: the subagents plugin's object's). */
export function agentTools(self: FacetSelf): void {
	thingTools(self, SubagentToolsKind, AGENT_TOOLS);
}

/**
 * `make`: subagent tools at a place, switched as those in effect there unless `enabled` and `disabled` say, and where
 * they apply.
 */
function make({ here, given }: SessionObjects) {
	return defineTool({
		name: "make",
		description:
			`Makes subagent tools in your session, or in a place (${WORKSPACE_FROM}; one place holds one: if one lives ` +
			"there, switch it instead), switched as those in effect there unless `enabled` (the subagent tools) and " +
			`\`disabled\` say (${DISABLED_IS}). Answers ` +
			"`{ subagentTools, applies }`: `in-effect` (your next request follows its switch), `overridden` (a nearer one " +
			"applies to you), `not-yet` (it applies at a later request, or is hidden in your session) or `elsewhere` (not " +
			`on your session's path). ${MAKER_NOTE}`,
		parameters: obj({ workspace: opt(WorkspaceId), enabled: opt(bool()), disabled: opt(SubagentToolsDisabled) }),
		structuredOutputSchema: obj({ subagentTools: SubagentToolsId, applies: Applies }),
		execute: async ({ workspace, enabled, disabled }, _api, context) => {
			// Read before the write, so nothing fails after it: the destination, what is in effect there, the path.
			const made = await chord(async (ctx) => {
				const nearest = await inEffectAt(here, workspace, SubagentToolsKind, ctx);
				const from = withTicks(nearest, "read");
				const session = here.info.value.workspace;
				const { located } = await ctx.get(Locate, { ...NOT_ASKED, workspace: session });
				if (located.value.kind !== "ready") throw noPlace(session);
				const onPath = located.value.path.some((row) => row.workspace === (workspace ?? session));
				const input = {
					enabled: enabled ?? from?.enabled.value ?? true,
					disabled: disabled ?? [...(from?.disabled.value ?? [])],
				};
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

/** `config`: subagent tools' switches. */
function config() {
	return defineTool({
		name: "config",
		description:
			`Reads subagent tools' switches (${SUBAGENT_TOOLS_FROM}). Answers \`{ enabled, disabled }\`: \`enabled\` ` +
			`whether the subagent tools (spawn, send, answer, configure, stop, list) are on; ${DISABLED_IS}.`,
		parameters: obj({ subagentTools: SubagentToolsId }),
		structuredOutputSchema: Switches,
		replay: "safe",
		execute: async ({ subagentTools }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const read = await getThingWith(SubagentToolsKind, subagentTools, "read", ctx);
					return { enabled: read.enabled.value, disabled: [...read.disabled.value] };
				}, context),
			),
	});
}

/** `switch`: the subagent tools or `manage` of subagent tools switched on or off. */
function switchOne() {
	return defineTool({
		name: "switch",
		description:
			`Switches \`tool\` of subagent tools you may edit (${SUBAGENT_TOOLS_FROM}) on (\`on: true\`) or off: ` +
			"`subagent` (left out) the subagent tools, `manage` whether the agents may manage subagent tools (off, these " +
			"tools are withheld where they apply); the other stays as it is. Answers `{ enabled, disabled }`: the " +
			"switches now.",
		parameters: obj({ subagentTools: SubagentToolsId, tool: opt(oneOf("subagent", MANAGE)), on: bool() }),
		structuredOutputSchema: Switches,
		execute: async ({ subagentTools, tool, on }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const edit = await getThingWith(SubagentToolsKind, subagentTools, "edit", ctx);
					if (tool === MANAGE)
						return { enabled: edit.enabled.value, disabled: await edit.switchTool({ tool, on }, ctx) };
					await edit.set({ enabled: on }, ctx);
					return { enabled: on, disabled: [...edit.disabled.value] };
				}, context),
			),
	});
}
