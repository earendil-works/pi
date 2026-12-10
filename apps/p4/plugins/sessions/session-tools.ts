// The session's own tools for its agents (`pi__sessions__session`, target §6, §9, §20): `make` makes a session in a
// workspace where the agents may make one (its own agents wait for a person's message: Send is a people's tick); `read`
// and `edit` read and change the calling session's settings, in the fields Session defaults have (`model`, `location`,
// `shared`, `opensWith`: what a session starts with is what it then has), plus its `name` and a `thinking` level alone.
// `edit` changes only the fields given, each through the method that owns it, as the agents (the session's objects,
// held as them): the model and the location through the agent thing's `setModel` and `moveLocation` (Configure); the
// name and what it opens with through its `Workspace`'s `setName` and `setOpensWith` (Rename); shared or Private
// through `setPrivate` (Share, Admin). The main agent changes the session: its model and location are the session's
// default for new top-level conversations and the main conversation's own (the agent thing's `main`), as a person's
// pick in the session does; a subagent (a task-owned conversation) changes only its own model and location, never the
// session's other settings. A location is a folder and, by
// its id or a name exactly one machine of the session has, a machine (left out: the one the conversation works on); it
// applies from the conversation's next run (the harness pins a run's location at its start). Every tick is checked
// before the first write; each field is its own commit, the server's checks first (a model the providers don't offer,
// Work on the machine). A model choice is one value (plugins.md §2's exception): `thinking` alone keeps the model the
// calling conversation runs on now (Durable's agent), so of two edits at once the last commit wins. Nothing is held
// beyond the session's objects.

import {
	agentTool,
	bool,
	type Context,
	type Ctx,
	forbidden,
	invalid,
	obj,
	opt,
	type P4Principal,
	type RegistryValue,
	SessionId,
	type Static,
	sessionOf,
	str,
	until,
	type ViewId,
	WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import { type ConversationKey, conversationKey, type ModelChoice, ThinkingLevel } from "@earendil-works/p4/v1/harness";
import { type ModelId, ModelProviderV1, type ProviderId } from "@earendil-works/p4/v1/providers";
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
import { topLevel, type SessionSettings as WorkerSettings } from "@earendil-works/p4/v1/worker/harness";
import {
	DefaultsFields,
	LocationOrNull,
	ModelChoiceOrNull,
	type SessionDefaults,
	SessionWorkspace,
	ViewOrNull,
} from "./contract.ts";
import type { SessionAgentRef } from "./contract.worker.ts";
import { moveWork } from "./move-work.ts";
import { PlaceInput, placeOf } from "./place.ts";

/** What the session's tools read of the worker's settings: the main conversation the agent thing names. */
type Followed = RegistryValue<WorkerSettings | undefined | null>;

/** The session's agent thing as the holding offers it (`SessionAgent`). */
type Agents = RegistryValue<SessionAgentRef | undefined>;

/**
 * The session kind's tools (`make`, `read`, `edit`), `settings` the worker's (the main conversation's), `agents` the
 * session's agent thing as the holding offers it.
 */
export function sessionToolsOf(settings: Followed, agents: Agents): KindToolsDeclaration {
	return {
		description: "Sessions: places with an agent of their own; make one in a workspace, read and edit your own.",
		tools: ({ here }) => [
			makeSession(here),
			readSession(here, agents, settings),
			editSession(here, agents, settings),
		],
	};
}

/** The session's agent thing, once the holding offers it. */
function agentOf(agents: Agents, context: Context): Promise<SessionAgentRef> {
	return until(agents, (agent): agent is SessionAgentRef => agent !== undefined, context);
}

/** The main conversation the worker's settings name, once they are known (a worker without them: refused). */
async function mainOf(settings: Followed, ctx: Ctx<P4Principal>): Promise<ConversationKey> {
	const known = await until(settings, (value) => value !== undefined, ctx);
	if (known === null || known === undefined || !known.known)
		throw invalid("args", "sessions: this worker has no session's settings");
	return known.main;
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

/** A session's settings' fields: its name and the fields of Session defaults. */
const SETTINGS = {
	name: str(),
	model: ModelChoiceOrNull,
	location: LocationOrNull,
	shared: bool(),
	opensWith: ViewOrNull,
};

/** A session's settings as `read` answers them (see `SETTINGS`). */
const SessionSettings = obj(SETTINGS);

/** A session's settings (see `SessionSettings`). */
type SessionSettings = SessionDefaults & { readonly name: string };

/** What `read` and `edit` say a session's `model` and `location` are, once for both. */
const MODEL_AND_LOCATION =
	"`model` (provider, model, thinking) and `location` (machine, folder) are the calling conversation's own, else the " +
	"session's";

/** `read`: the calling session's settings. */
function readSession(here: SessionObjects["here"], agents: Agents, settings: Followed) {
	return defineTool({
		name: "read",
		description:
			"Reads your session's settings: `name`, `model`, `location`, `shared` (false: Private) and `opensWith` (the " +
			`view it opens in, \`null\`: the place's), the fields Session defaults have; ${MODEL_AND_LOCATION}.`,
		parameters: obj({}),
		structuredOutputSchema: SessionSettings,
		replay: "safe",
		execute: async (_args, api, context) =>
			answered(
				await chord(
					async (ctx) =>
						settingsOf(
							here,
							await agentOf(agents, ctx),
							conversationKey(api.conversationId),
							await mainOf(settings, ctx),
							ctx,
						),
					context,
				),
			),
	});
}

/**
 * Session `here`'s settings as conversation `conversation` has them: its own model and location, else the main
 * conversation's, else the session's (`agent`'s row; a conversation's `null` follows its owner again).
 */
async function settingsOf(
	here: SessionObjects["here"],
	agent: SessionAgentRef,
	conversation: ConversationKey,
	main: ConversationKey,
	ctx: Ctx<P4Principal>,
): Promise<SessionSettings> {
	// The conversations' own choices are a list, with a value only while followed: followed for this read.
	const rows = (await until(agent.settings, () => true, ctx)).rows;
	const own = (key: ConversationKey) => rows.find((row) => row.conversation === key);
	const info = here.info.value;
	return {
		name: info.name,
		model: own(conversation)?.model ?? own(main)?.model ?? agent.model.value,
		location: own(conversation)?.location ?? own(main)?.location ?? agent.location.value,
		// The session's own workspace: its agents are present in it.
		shared: info.present ? !info.private : true,
		opensWith: info.opensWith?.kind === "view" ? info.opensWith.view : null,
	};
}

/** What `edit` answers: the settings as written, and when they apply. */
const Edited = obj({ ...SETTINGS, note: str() });

/** `edit`: the calling session's settings, those given changed, the others kept. */
function editSession(here: SessionObjects["here"], agents: Agents, settings: Followed) {
	return defineTool({
		name: "edit",
		description:
			"Changes your session's settings: the fields you give change, the others stay (the fields of `read`, as " +
			"Session defaults have them). As the main agent, `model` and `location` change the session (new " +
			"conversations start with them) and your conversation; as a subagent, only your own, and the session's other " +
			"settings are not yours to change. `location`: `folder`, a full path, and `machine`, a machine's id or a name " +
			"exactly one machine here has (left out: the one you work on; needs Work there). `model` takes a model's " +
			`\`provider\` and \`model\` (a mentioned model's, \`<mention type="pi.providers.model" …/>\`, or a row of ` +
			`${agentTool(ModelProviderV1.name, "models")}) with a \`thinking\` level; \`thinking\` alone changes only ` +
			"the level of the model you run on now (a mentioned level's `level`); a model that thinks less uses its " +
			"nearest level. To change model and level, give both in one call. `name` renames the session; " +
			"`shared: false` makes it Private (needs Share, Admin). Change only what you were asked to; a mention alone " +
			"is no request to switch. Model and location apply from your next run (after this answer). Answers the " +
			`settings as written and \`note\`: from when; ${MODEL_AND_LOCATION}.`,
		parameters: obj({
			name: opt(str({ min: 1, max: 200 })),
			...DefaultsFields,
			location: opt(PlaceInput),
			thinking: opt(ThinkingLevel),
		}),
		structuredOutputSchema: Edited,
		execute: async (edit, api, context) => {
			const { name, model, location, shared, opensWith, thinking } = edit;
			if ([name, model, location, shared, opensWith, thinking].every((field) => field === undefined))
				throw invalid(
					"args",
					"sessions: edit takes at least one of name, model, thinking, location, shared, opensWith",
				);
			const conversation = conversationKey(api.conversationId);
			// The session's own fields are the top-level conversations' (the main one, a branch of the session's tree).
			if ([name, shared, opensWith].some((field) => field !== undefined) && !(await topLevel(api, context)))
				throw forbidden(
					"sessions: a subagent changes only its own model and location; the session is your owner's",
				);
			// The model a thinking level alone keeps: the one the calling conversation runs on now.
			const chosen = model === undefined && thinking !== undefined ? await runningChoice(api, context) : model;
			const choice =
				thinking === undefined || chosen === undefined || chosen === null ? chosen : { ...chosen, thinking };
			const edited = await chord(
				async (ctx) =>
					applyEdit(
						here,
						await agentOf(agents, ctx),
						{ conversation, main: await mainOf(settings, ctx) },
						{ name, model: choice, location, shared, opensWith },
						ctx,
					),
				context,
			);
			return answered(edited);
		},
	});
}

/** An edit as `applyEdit` writes it: the fields given, `model` the whole choice (a level alone made whole). */
type Edit = {
	readonly name?: string | undefined;
	readonly model?: ModelChoice | null | undefined;
	readonly location?: { readonly folder: string; readonly machine?: string | undefined } | null | undefined;
	readonly shared?: boolean | undefined;
	readonly opensWith?: ViewId | null | undefined;
};

/**
 * Writes `edit` on session `here` and its agent thing `agent` for conversation `conversation` (the main one also writes
 * the session's model and location), each field through the method that owns it, once every tick it needs is granted
 * now; answers the settings as written and when they apply.
 */
async function applyEdit(
	here: SessionObjects["here"],
	agent: SessionAgentRef,
	{ conversation, main }: { readonly conversation: ConversationKey; readonly main: ConversationKey },
	edit: Edit,
	ctx: Ctx<P4Principal>,
): Promise<Static<typeof Edited>> {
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
	const before = await settingsOf(here, agent, conversation, main, ctx);
	const to =
		location === undefined
			? undefined
			: location === null
				? NOWHERE
				: await placeOf(here, location, before.location, ctx);
	const session = conversation === main;
	// The writes the server checks most come first: a model the providers don't offer, Work on a machine.
	if (configure !== undefined && model !== undefined) {
		if (session) await configure.setModel({ model }, ctx);
		await configure.setModel({ conversation, model }, ctx);
	}
	if (configure !== undefined && to !== undefined) await moveWork(configure, conversation, to.location, ctx);
	if (rename !== undefined && name !== undefined) await rename.setName({ name }, ctx);
	if (rename !== undefined && opensWith !== undefined)
		await rename.setOpensWith({ opensWith: opensWith === null ? null : { kind: "view", view: opensWith } }, ctx);
	if (share !== undefined && shared !== undefined) await share.setPrivate({ private: !shared }, ctx);
	return {
		name: name ?? before.name,
		model: model === undefined ? before.model : model,
		location: to === undefined ? before.location : to.location,
		shared: shared ?? before.shared,
		opensWith: opensWith === undefined ? before.opensWith : opensWith,
		note:
			to === undefined || to.location === null
				? "Settings written; a model or location applies from your next run (after this answer)."
				: `You'll work in ${to.location.folder} on ${to.name} from your next run (after this answer).`,
	};
}

/** Where a conversation moved to nowhere works. */
const NOWHERE = { location: null, name: "" } as const;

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
