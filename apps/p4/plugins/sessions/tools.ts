// The sessions plugin's tools for a session's agents (target §6, §9, §20). Session defaults (`p4__sessions__defaults`)
// are an acting override kind: `make` makes an Override here at a place (Admin there for agents), starting from the
// defaults in effect there with the given fields replacing them; `read` and `edit` act on one by id, opened for the
// call (`getThingWith`), Edit an agent's only at Admin; `edit` changes only the fields given, in the store's commit
// (`setFields`), so a script's edits at once all hold. Sessions (`p4__sessions__session`): `make` makes a session in a
// workspace where the agents may make one; the new session's own agents wait for a person's message (Send is a
// people's tick). Nothing is held for either.

import {
	agentTool,
	bool,
	type FacetSelf,
	obj,
	opt,
	SessionId,
	sessionOf,
	str,
	Workspace,
	WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import {
	answered,
	chord,
	defineTool,
	getThingWith,
	inEffectAt,
	MAKER_NOTE,
	makeAsAgents,
	makeWorkspaceAsAgents,
	type SessionObjects,
	thingTools,
	workspaceTools,
} from "@earendil-works/p4/v1/worker";
import {
	DefaultsFields,
	FIRST_DEFAULTS,
	LocationOrNull,
	ModelChoiceOrNull,
	SessionDefaults,
	SessionDefaultsId,
	SessionDefaultsKind,
	SessionWorkspace,
} from "./contract.ts";

/** Where a Defaults' id comes from, as the tools' descriptions say it. */
const DEFAULTS_FROM = `\`defaults\` from ${agentTool(Workspace.name, "things")} or a make's answer`;

/** Where a workspace's id comes from, as the tools' descriptions say it. */
const WORKSPACE_FROM = `\`workspace\` from ${agentTool(Workspace.name, "workspaces")}`;

/** Gives the session's agents the sessions plugin's tools (`self`: the plugin's worker facet's). */
export function sessionTools(self: FacetSelf): void {
	thingTools(self, SessionDefaultsKind, {
		description: "Session defaults: what a new session made at or below their place starts with.",
		tools: ({ here }) => [makeDefaults(here), readDefaults(), editDefaults()],
	});
	workspaceTools(self, SessionWorkspace, {
		description: "Sessions: places with an agent of their own; make one in a workspace.",
		tools: ({ here }) => [makeSession(here)],
	});
}

/** `make`: an Override here of the session defaults at a place, from the ones in effect there. */
function makeDefaults(here: SessionObjects["here"]) {
	return defineTool({
		name: "make",
		description:
			`Makes session defaults in your session, or in a place (${WORKSPACE_FROM}; one place holds one: if one lives ` +
			"there, edit it), starting from those in effect there; the fields you give replace theirs. Answers " +
			`\`{ defaults }\`. ${MAKER_NOTE}`,
		parameters: obj({ workspace: opt(WorkspaceId), name: opt(str({ min: 1, max: 200 })), ...DefaultsFields }),
		structuredOutputSchema: obj({ defaults: SessionDefaultsId }),
		execute: async ({ workspace, name = "Defaults", ...given }, _api, context) => {
			const defaults = await chord(async (ctx) => {
				const nearest = await inEffectAt(here, workspace, SessionDefaultsKind, ctx);
				const from = withTicks(nearest, "read")?.defaults.value ?? FIRST_DEFAULTS;
				return makeAsAgents(
					here,
					workspace,
					SessionDefaultsKind,
					{ name, input: { defaults: { ...from, ...given } } },
					ctx,
				);
			}, context);
			return answered({ defaults });
		},
	});
}

/** `read`: session defaults' values. */
function readDefaults() {
	return defineTool({
		name: "read",
		description: `Reads session defaults' values (${DEFAULTS_FROM}).`,
		parameters: obj({ defaults: SessionDefaultsId }),
		structuredOutputSchema: SessionDefaults,
		replay: "safe",
		execute: async ({ defaults }, _api, context) =>
			answered(
				await chord(
					async (ctx) => (await getThingWith(SessionDefaultsKind, defaults, "read", ctx)).defaults.value,
					context,
				),
			),
	});
}

/** `edit`: session defaults' values changed, those left out kept: in the store's commit, so edits at once both hold. */
function editDefaults() {
	return defineTool({
		name: "edit",
		description:
			`Changes session defaults you may edit (${DEFAULTS_FROM}): the fields you give replace theirs, the others ` +
			"stay. Answers the values as set.",
		parameters: obj({ defaults: SessionDefaultsId, ...DefaultsFields }),
		structuredOutputSchema: SessionDefaults,
		execute: async ({ defaults, ...given }, _api, context) =>
			answered(
				await chord(
					async (ctx) => (await getThingWith(SessionDefaultsKind, defaults, "edit", ctx)).setFields(given, ctx),
					context,
				),
			),
	});
}

/** `make`: a session in a workspace where the agents may make one. */
function makeSession(here: SessionObjects["here"]) {
	return defineTool({
		name: "make",
		description:
			`Makes a session in a workspace (${WORKSPACE_FROM}): a place with an agent of its own. \`shared: false\` ` +
			"makes it Private (only people given a role in it, and Admins from above, see it); left out, `shared`, " +
			"`model` and `location` follow the nearest session defaults. Its own agents wait for a person's message. " +
			`Answers \`{ session }\`. ${MAKER_NOTE}`,
		parameters: obj({
			workspace: WorkspaceId,
			name: str({ min: 1, max: 200 }),
			model: opt(ModelChoiceOrNull),
			location: opt(LocationOrNull),
			shared: opt(bool()),
		}),
		structuredOutputSchema: obj({ session: SessionId }),
		execute: async ({ workspace, name, ...input }, _api, context) => {
			const made = await chord(
				(ctx) => makeWorkspaceAsAgents(here, workspace, SessionWorkspace, { name, input }, ctx),
				context,
			);
			return answered({ session: sessionOf(made) });
		},
	});
}
