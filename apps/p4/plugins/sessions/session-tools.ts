// The session's own tools for its agents (`pi__sessions__session`, target §6, §9, §20): `make` makes a session in a
// workspace where the agents may make one (its own agents wait for a person's message: Send is a people's tick);
// `read` and `edit` read and change the calling session's settings, in the fields Session defaults have (`model`,
// `location`, `shared`, `opensWith`: what a session starts with is what it then has), plus its `name` and a `thinking`
// level alone. `edit` changes only the fields given, each through the method that owns it, as the agents (the session's
// objects, held as them): the session's model and location through the agent thing's `setModel` and `moveLocation`
// (Configure), both the session's default for new top-level conversations and the calling conversation's own, as a
// person's pick in the session does; its name and what it opens with through its `Workspace`'s `setName` and
// `setOpensWith` (Rename); shared or Private through `setPrivate` (Share, Admin). Every tick is checked before the first
// write; each field is its own commit, the server's checks first (a model the providers don't offer, a machine the
// agents may not work on). A model choice is one value (plugins.md §2's exception): `thinking` alone keeps the model the
// calling conversation runs on now (Durable's agent), so of two edits at once the last commit wins. Subagents may read,
// not edit: the session is their owner's. Nothing is held beyond the session's objects.

import {
	agentTool,
	bool,
	type Context,
	type ConversationKey,
	type Ctx,
	conversationKey,
	forbidden,
	invalid,
	type Location,
	type ModelChoice,
	type ModelId,
	ModelProviderV1,
	obj,
	opt,
	type P4Principal,
	type ProviderId,
	SessionId,
	sessionOf,
	str,
	ThinkingLevel,
	until,
	type ViewId,
	WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import {
	answered,
	chord,
	defineTool,
	type KindToolsDeclaration,
	MAKER_NOTE,
	makeWorkspaceAsAgents,
	type SessionObjects,
	type ToolExecutionApi,
	WORKSPACE_FROM,
} from "@earendil-works/p4/v1/worker";
import {
	DefaultsFields,
	LocationOrNull,
	ModelChoiceOrNull,
	type SessionDefaults,
	SessionWorkspace,
	ViewOrNull,
} from "./contract.ts";

/** The session kind's tools: `make`, `read`, `edit`. */
export const SESSION_TOOLS: KindToolsDeclaration = {
	description: "Sessions: places with an agent of their own; make one in a workspace, read and edit your own.",
	tools: ({ here, agent }) => [makeSession(here), readSession(here, agent), editSession(here, agent)],
};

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

/** A session's settings as `read` and `edit` answer them: its name and the fields of Session defaults. */
const SessionSettings = obj({
	name: str(),
	model: ModelChoiceOrNull,
	location: LocationOrNull,
	shared: bool(),
	opensWith: ViewOrNull,
});

/** A session's settings (see `SessionSettings`). */
type SessionSettings = SessionDefaults & { readonly name: string };

/** What `read` and `edit` say a session's `model` and `location` are, once for both. */
const MODEL_AND_LOCATION =
	"`model` (provider, model, thinking) and `location` (machine, folder) are the calling conversation's own, else the " +
	"session's default for new conversations";

/** `read`: the calling session's settings. */
function readSession(here: SessionObjects["here"], agent: SessionObjects["agent"]) {
	return defineTool({
		name: "read",
		description:
			"Reads your session's settings: `name`, `model`, `location`, `shared` (false: Private) and `opensWith` (the " +
			`view it opens in, \`null\`: the place's), the fields Session defaults have; ${MODEL_AND_LOCATION}.`,
		parameters: obj({}),
		structuredOutputSchema: SessionSettings,
		replay: "safe",
		execute: async (_args, api, context) =>
			answered(await chord((ctx) => settingsOf(here, agent, conversationKey(api.conversationId), ctx), context)),
	});
}

/**
 * Session `here`'s settings as the calling conversation `conversation` has them: its own model and location, else the
 * session's (`agent`'s row; a conversation's `null` follows its owner again).
 */
async function settingsOf(
	here: SessionObjects["here"],
	agent: SessionObjects["agent"],
	conversation: ConversationKey,
	ctx: Ctx<P4Principal>,
): Promise<SessionSettings> {
	// The conversations' own choices are a list, with a value only while followed: followed for this read.
	const own = (await until(agent.settings, () => true, ctx)).rows.find((row) => row.conversation === conversation);
	const info = here.info.value;
	const opensWith = info.opensWith?.kind === "view" ? info.opensWith.view : null;
	return {
		name: info.name,
		model: own?.model ?? agent.model.value,
		location: own?.location ?? agent.location.value,
		// The session's own workspace: its agents are present in it.
		shared: info.present ? !info.private : true,
		opensWith,
	};
}

/** `edit`: the calling session's settings, those given changed, the others kept. */
function editSession(here: SessionObjects["here"], agent: SessionObjects["agent"]) {
	return {
		...defineTool({
			name: "edit",
			description:
				"Changes your session's settings: the fields you give change, the others stay (the fields of `read`, as " +
				"Session defaults have them). `model` and `location` change the session's default for new conversations " +
				"and your conversation's own, from your next request on once the session takes them; `model` takes a " +
				`model's \`provider\` and \`model\` (a mentioned model's, \`<mention type="pi.providers.model" …/>\`, or a ` +
				`row of ${agentTool(ModelProviderV1.name, "models")}) with a \`thinking\` level. \`thinking\` alone ` +
				"changes only the level of the model you run on now (a mentioned level's `level`); a model that thinks less " +
				"uses its nearest level. To change model and level, give both in one call. `name` renames the session; " +
				"`shared: false` makes it Private (needs Share, Admin). Change only what you were asked to; a mention alone " +
				`is no request to switch. Answers the settings as written; ${MODEL_AND_LOCATION}.`,
			parameters: obj({ name: opt(str({ min: 1, max: 200 })), ...DefaultsFields, thinking: opt(ThinkingLevel) }),
			structuredOutputSchema: SessionSettings,
			execute: async (edit, api, context) => {
				const { name, model, location, shared, opensWith, thinking } = edit;
				if ([name, model, location, shared, opensWith, thinking].every((field) => field === undefined))
					throw invalid(
						"args",
						"sessions: edit takes at least one of name, model, thinking, location, shared, opensWith",
					);
				// The model a thinking level alone keeps: the one the calling conversation runs on now.
				const chosen = model === undefined && thinking !== undefined ? await runningChoice(api, context) : model;
				const choice =
					thinking === undefined || chosen === undefined || chosen === null ? chosen : { ...chosen, thinking };
				const conversation = conversationKey(api.conversationId);
				return answered(
					await chord((ctx) => applyEdit(here, agent, conversation, { ...edit, model: choice }, ctx), context),
				);
			},
		}),
		// The session is the main agent's: a subagent reads it, never edits it.
		scope: "main" as const,
	};
}

/** An edit as `applyEdit` writes it: the fields given, `model` the whole choice (a level alone made whole). */
type Edit = {
	readonly name?: string | undefined;
	readonly model?: ModelChoice | null | undefined;
	readonly location?: Location | null | undefined;
	readonly shared?: boolean | undefined;
	readonly opensWith?: ViewId | null | undefined;
};

/**
 * Writes `edit` on session `here` and its agent thing `agent` for conversation `conversation`, each field through the
 * method that owns it, once every tick it needs is granted now; answers the settings as written.
 */
async function applyEdit(
	here: SessionObjects["here"],
	agent: SessionObjects["agent"],
	conversation: ConversationKey,
	edit: Edit,
	ctx: Ctx<P4Principal>,
): Promise<SessionSettings> {
	const { name, model, location, shared, opensWith } = edit;
	// Every tick first, from the references now: nothing is written when one is missing.
	const configure =
		model === undefined && location === undefined
			? undefined
			: (withTicks(agent, "configure") ?? refuse("choose this session's model or location", "Configure"));
	const rename =
		name === undefined && opensWith === undefined
			? undefined
			: (withTicks(here, "rename") ?? refuse("rename this session", "Rename"));
	const share =
		shared === undefined
			? undefined
			: (withTicks(here, "share") ?? refuse("make this session shared or Private", "Share (Admin)"));
	const before = await settingsOf(here, agent, conversation, ctx);
	// The writes the server checks most come first: a model the providers don't offer, a machine.
	if (configure !== undefined && model !== undefined) {
		await configure.setModel({ model }, ctx);
		await configure.setModel({ conversation, model }, ctx);
	}
	if (configure !== undefined && location !== undefined) {
		await configure.moveLocation({ location }, ctx);
		await configure.moveLocation({ conversation, location }, ctx);
	}
	if (rename !== undefined && name !== undefined) await rename.setName({ name }, ctx);
	if (rename !== undefined && opensWith !== undefined)
		await rename.setOpensWith({ opensWith: opensWith === null ? null : { kind: "view", view: opensWith } }, ctx);
	if (share !== undefined && shared !== undefined) await share.setPrivate({ private: !shared }, ctx);
	return {
		name: name ?? before.name,
		model: model === undefined ? before.model : model,
		location: location === undefined ? before.location : location,
		shared: shared ?? before.shared,
		opensWith: opensWith === undefined ? before.opensWith : opensWith,
	};
}

/** The choice the calling conversation runs on now (Durable's agent); refused while it has no model. */
async function runningChoice(api: Pick<ToolExecutionApi, "agent">, context: Context): Promise<ModelChoice> {
	const now = await api.agent(context);
	if (now.model === undefined) throw invalid("args", "sessions: this conversation has no model yet: give `model`");
	// Durable's provider is the model provider's thing id (the harness registers each provider under it), its model id
	// the provider's own.
	return {
		provider: now.model.provider as ProviderId,
		model: now.model.modelId as ModelId,
		thinking: now.thinkingLevel,
	};
}

/** The refusal of a change the agents' grant here doesn't give, naming the tick a person may give. */
function refuse(what: string, tick: string): never {
	throw forbidden(`sessions: you may not ${what} (ask a person for ${tick})`);
}
