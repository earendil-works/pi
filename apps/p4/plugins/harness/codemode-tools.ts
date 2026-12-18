// The code mode kind's part and tools for a session's agents (target §6, §8): `make`, `config`, `switch` and
// `configure`, as every agent tools kind names them, given while the nearest code mode thing held keeps `manage` on (its
// part withholds them otherwise, and a call is refused: `managed-tools.ts`). A switch or a change of values writes in
// its value's transaction, so a script's changes all hold at once. A make on the session's path changes the agent's own
// tools: everything that can fail is read before the write, and after the commit the tool answers where the made one
// applies from the harness's own give (`given`). With code mode off these tools are behind code mode too: only people
// switch it back on, in Settings.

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
import { againWhen } from "./again-when.ts";
import { inEffectAt, MAKER_NOTE, makeAsAgents, noPlace, WORKSPACE_FROM } from "./agent-make.ts";
import {
	CODEMODE_CHANGE_FIELDS,
	CodemodeDisabled,
	CodemodeId,
	CodemodeKind,
	CodemodeValues,
	FIRST_CODEMODE,
	MaxOutputTokens,
} from "./codemode-kind.ts";
import { getThingWith } from "./get-thing.ts";
import { answered, defineTool, type GivenAnswer, type SessionObjects } from "./harness-part.ts";
import { managedPart, managedTools } from "./managed-tools.ts";
import { thingHarness } from "./thing-harness.ts";
import { type KindToolsDeclaration, thingTools } from "./thing-tools.ts";
import { MANAGE } from "./tool-switches.ts";

/** Where a make applies for the agent that made it (see the file's head). */
const Applies = oneOf("in-effect", "overridden", "not-yet", "elsewhere");

/** What the harness's give of a made code mode thing says of it. */
const APPLIES: Readonly<Record<GivenAnswer, Static<typeof Applies>>> = {
	last: "in-effect",
	"not-last": "overridden",
	"not-given": "not-yet",
};

/** Where a code mode thing's id comes from, as the tools' descriptions say it. */
const CODEMODE_FROM = `\`codemode\` from ${agentTool(Workspace.name, "things")} or a make's answer`;

/** A code mode thing's switch, values and switches off, as `config` answers them. */
const Config = obj({ enabled: bool(), maxOutputTokens: MaxOutputTokens, disabled: CodemodeDisabled });

/** The code mode kind's tools for the agents, as `thingTools` takes them: each refused while `manage` is off. */
export const CODEMODE_TOOLS: KindToolsDeclaration = {
	description: "Code mode: whether the agents at and below their place get scripts, and a script's output budget.",
	tools: (objects) => managedTools(objects.here, CodemodeKind, [make(objects), config(), switchOne(), configure()]),
};

/**
 * Registers code mode's part (`self`: the harness's worker facet's): its things held for the runtime, which reads the
 * nearest (`codemode-choice.ts`), and the kind's own tools withheld while the nearest held with Read has `manage` off,
 * given again when `manage` flips.
 */
export function codemodePart(self: FacetSelf): void {
	thingHarness(self, CodemodeKind, (things) => {
		const read = withTicks(things.at(-1)?.ref, "read");
		if (read === undefined) return {};
		return {
			...managedPart(read.disabled.value),
			again: againWhen([read.disabled], (now) => now.includes(MANAGE)),
		};
	});
}

/** Gives the session's agents the code mode kind's tools (`self`: the harness's worker facet's). */
export function codemodeTools(self: FacetSelf): void {
	thingTools(self, CodemodeKind, CODEMODE_TOOLS);
}

/** `make`: code mode at a place, from the one in effect there, and where it applies for this agent. */
function make({ here, given }: SessionObjects) {
	return defineTool({
		name: "make",
		description:
			`Makes code mode in your session, or in a place (${WORKSPACE_FROM}; needs Admin there: your session's own ` +
			"agents are Editor of it, so give a `workspace` where you are Admin; one place holds one: if one lives there, " +
			"switch or configure it instead), starting from the one in effect there; `enabled`, `maxOutputTokens` " +
			'(a script\'s output budget when it sets none) and `disabled` (`["manage"]`: the agents there lose these ' +
			"tools) replace its values. Answers `{ codemode, applies }`: " +
			"`in-effect` (your next request has it), `overridden` (a nearer one applies to you), `not-yet` (it applies " +
			`at a later request, or is hidden in your session) or \`elsewhere\` (not on your session's path). ${MAKER_NOTE}`,
		parameters: obj({
			workspace: opt(WorkspaceId),
			enabled: opt(bool()),
			maxOutputTokens: opt(MaxOutputTokens),
			disabled: opt(CodemodeDisabled),
		}),
		structuredOutputSchema: obj({ codemode: CodemodeId, applies: Applies }),
		execute: async ({ workspace, enabled, maxOutputTokens, disabled }, _api, context) => {
			// Read before the write, so nothing fails after it: the destination, what is in effect there, the path.
			const made = await chord(async (ctx) => {
				const nearest = withTicks(await inEffectAt(here, workspace, CodemodeKind, ctx), "read");
				const session = here.info.value.workspace;
				const { located } = await ctx.get(Locate, { ...NOT_ASKED, workspace: session });
				if (located.value.kind !== "ready") throw noPlace(session);
				const onPath = located.value.path.some((row) => row.workspace === (workspace ?? session));
				const input = {
					enabled: enabled ?? nearest?.enabled.value ?? FIRST_CODEMODE.enabled,
					maxOutputTokens: maxOutputTokens ?? nearest?.maxOutputTokens.value ?? FIRST_CODEMODE.maxOutputTokens,
					disabled: disabled ?? [...(nearest?.disabled.value ?? FIRST_CODEMODE.disabled)],
				};
				return {
					codemode: await makeAsAgents(here, workspace, CodemodeKind, { name: "Code mode", input }, ctx),
					onPath,
				};
			}, context);
			const applies = made.onPath ? APPLIES[await given(CodemodeKind, made.codemode, context)] : "elsewhere";
			return answered({ codemode: made.codemode, applies });
		},
	});
}

/** `config`: whether code mode is on, its values and its switches off. */
function config() {
	return defineTool({
		name: "config",
		description:
			`Reads whether code mode is on, a script's default output budget and \`disabled\` (\`["manage"]\`: the ` +
			`agents there lack these tools) (${CODEMODE_FROM}).`,
		parameters: obj({ codemode: CodemodeId }),
		structuredOutputSchema: Config,
		replay: "safe",
		execute: async ({ codemode }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const read = await getThingWith(CodemodeKind, codemode, "read", ctx);
					return {
						enabled: read.enabled.value,
						maxOutputTokens: read.maxOutputTokens.value,
						disabled: [...read.disabled.value],
					};
				}, context),
			),
	});
}

/** `switch`: code mode on or off, or with `tool: "manage"` its `manage` switch (in its value's transaction). */
function switchOne() {
	return defineTool({
		name: "switch",
		description:
			`Switches code mode on (\`on: true\`) or off where you may edit it (${CODEMODE_FROM}). Off, the agents there ` +
			"lose scripts and every tool behind them, these included: only a person switches it on again. Answers " +
			'`{ enabled }`. With `tool: "manage"` it switches whether the agents there get these tools instead, ' +
			"answering `{ disabled }`: the switches off now.",
		parameters: obj({ codemode: CodemodeId, tool: opt(oneOf(MANAGE)), on: bool() }),
		structuredOutputSchema: obj({ enabled: opt(bool()), disabled: opt(CodemodeDisabled) }),
		execute: async ({ codemode, tool, on }, _api, context) =>
			chord(async (ctx) => {
				const edit = await getThingWith(CodemodeKind, codemode, "edit", ctx);
				if (tool === undefined) return answered({ enabled: await edit.switchCodemode({ on }, ctx) });
				return answered({ disabled: await edit.switchTool({ tool, on }, ctx) });
			}, context),
	});
}

/** `configure`: the values given changed, the others kept (in its value's transaction). */
function configure() {
	return defineTool({
		name: "configure",
		description:
			`Changes code mode's values you give where you may edit it (${CODEMODE_FROM}): \`maxOutputTokens\`, a ` +
			"script's output budget when its options line sets none. Answers the values now.",
		parameters: obj({ codemode: CodemodeId, ...CODEMODE_CHANGE_FIELDS }),
		structuredOutputSchema: CodemodeValues,
		execute: async ({ codemode, ...change }, _api, context) =>
			answered(
				await chord(
					async (ctx) => (await getThingWith(CodemodeKind, codemode, "edit", ctx)).configure(change, ctx),
					context,
				),
			),
	});
}
