// The sessions plugin's tools for a session's agents (target §6, §9, §20). Session defaults (`pi__sessions__defaults`)
// are an acting override kind: `make` makes an Override here at a place (Admin there for agents), starting from the
// defaults in effect there with the given fields replacing them; `read` and `edit` act on one by id, opened for the
// call (`getThingWith`), Edit an agent's only at Admin; `edit` changes only the fields given, in the store's commit
// (`setFields`), so a script's edits at once all hold. Sessions (`pi__sessions__session`): `make` makes a session in a
// workspace where the agents may make one; the new session's own agents wait for a person's message (Send is a
// people's tick). The session's agent thing (`pi__sessions__agent`): `set_model` switches the calling conversation's
// model or thinking level through the agent thing's `setModel` (Configure, which the session's own agents hold), the
// other kept as the conversation runs now; its `model` takes what a model mention carries. Nothing is held for any of
// them but the agent thing, which the session's objects hold already.

import {
	agentTool,
	bool,
	conversationKey,
	type FacetSelf,
	forbidden,
	invalid,
	ModelChoice,
	type ModelId,
	ModelProviderV1,
	obj,
	opt,
	type ProviderId,
	SessionId,
	sessionOf,
	str,
	ThinkingLevel,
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
	type KindToolsDeclaration,
	MAKER_NOTE,
	makeAsAgents,
	makeWorkspaceAsAgents,
	type SessionObjects,
	thingTools,
	WORKSPACE_FROM,
	workspaceTools,
} from "@earendil-works/p4/v1/worker";
import {
	AgentKind,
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
	thingTools(self, AgentKind, AGENT_THING_TOOLS);
}

/** The session's agent thing's tools: `set_model`. */
export const AGENT_THING_TOOLS: KindToolsDeclaration = {
	description: "Your session's agents: switch the model or thinking level you work with.",
	tools: ({ agent }) => [setModel(agent)],
};

/** `make`: an Override here of the session defaults at a place, from the ones in effect there. */
function makeDefaults(here: SessionObjects["here"]) {
	return defineTool({
		name: "make",
		description:
			`Makes session defaults in your session, or in a place (${WORKSPACE_FROM}; one place holds one: if one ` +
			"lives there, edit it), starting from those in effect there; the fields you give replace theirs. Answers " +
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

/**
 * A model as `set_model` takes it: its model provider (the thing's id) and its id there, as a model mention gives them
 * (the providers plugin's `ModelSubject`, which `/v1` doesn't export; nor its type's name, written out below).
 */
const ModelNamed = obj({
	provider: str<ProviderId>({ min: 1, max: 200 }),
	model: str<ModelId>({ min: 1, max: 200 }),
});

/**
 * `set-model`: the calling conversation's model and thinking level, the one left out kept as the conversation runs now
 * (Durable's agent, which follows A's row once the worker applied it). The whole choice is written, as `setModel` takes
 * it (a model choice is one value: plugins.md §2's exception): two calls at once each keep the other's part as it was,
 * and the last commit wins, so the description asks for both parts in one call.
 */
function setModel(agent: SessionObjects["agent"]) {
	return defineTool({
		name: "set-model",
		description:
			"Chooses the model or the thinking level you work with in this conversation; the one you leave out stays as " +
			"you run now, so to change both pass both in one call. The choice applies once your session takes it, " +
			"usually from your next request. `model` takes a model's `provider` and `model`: from a mentioned model " +
			`(\`<mention type="pi.providers.model" provider model …/>\`) or a row of ${agentTool(ModelProviderV1.name, "models")}. ` +
			"`thinking` takes a level (a mentioned thinking level's `level`); a model that thinks less uses its nearest " +
			"level. Switch only when asked to; a mention alone is no request to switch. Answers the choice as written.",
		parameters: obj({ model: opt(ModelNamed), thinking: opt(ThinkingLevel) }),
		structuredOutputSchema: ModelChoice,
		execute: async ({ model, thinking }, api, context) => {
			if (model === undefined && thinking === undefined)
				throw invalid("args", "sessions: set_model takes `model`, `thinking` or both");
			const now = await api.agent(context);
			// Durable's provider is the model provider's thing id: the harness registers each provider under it.
			const provider = model?.provider ?? (now.model?.provider as ProviderId | undefined);
			const id = model?.model ?? (now.model?.modelId as ModelId | undefined);
			if (provider === undefined || id === undefined)
				throw invalid("args", "sessions: this conversation has no model yet: give `model`");
			const choice: ModelChoice = { provider, model: id, thinking: thinking ?? now.thinkingLevel };
			await chord(async (ctx) => {
				// The reference decides now: Configure taken back since the tools were built refuses the call. A reference
				// loading keeps its last grant, and the call waits for it or rejects once it is gone.
				const configure = withTicks(agent, "configure");
				if (configure === undefined)
					throw forbidden("sessions: you may not choose this session's models (ask a person for Configure)");
				await configure.setModel({ conversation: conversationKey(api.conversationId), model: choice }, ctx);
			}, context);
			return answered(choice);
		},
	});
}
