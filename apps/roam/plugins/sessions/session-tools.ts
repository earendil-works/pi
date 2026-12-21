// The session's own tools for its agents (`pi__sessions__session`, target §6, §9, §20): make, config and configure a session,
// and archive their own (`archive-own.ts`).
// A made session's agents wait for a person's message: Send is a people's tick. `configure` writes each field through the
// method that owns it, as the agents. The main agent changes the session (its defaults and the main conversation's
// own); a subagent changes only its own model and location. Both apply from the conversation's next request or tool
// call, also in the run that made the edit (the harness reads the location at each call). With `session`, `config`
// answers another session's settings (its main conversation's model and location, else its default), and the main
// agent edits another session the same way, through that session's `Workspace` and agent thing held for the call: its
// model and location are its main conversation's and its default (Configure on its agent thing, Editor; a location
// also the machine rule for the callers and its agents, the server's), its name, view and sharing need Rename and
// Share there, as a person's.
//
// Every tick is checked before the first write; each field is its own commit, the server's checks first. A model choice
// is one value (plugins.md §2's exception): `thinking` alone keeps the model the calling conversation runs on now, so
// of two edits at once the last commit wins. Nothing is held beyond the session's objects.

import {
	agentKind,
	agentTool,
	bool,
	type Context,
	type Ctx,
	forbidden,
	invalid,
	isChordError,
	type MessageData,
	obj,
	opt,
	type PiRoamPrincipal,
	type Reference,
	type RegistryValue,
	SessionId,
	type Static,
	sessionOf,
	str,
	thingsMessages,
	until,
	type ViewId,
	Workspace,
	WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import {
	type ConversationKey,
	conversationKey,
	type ModelChoice,
	ThinkingLevel,
} from "@earendil-works/pi-roam/v1/harness";
import { type ModelId, ModelProviderV2, type ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { chord, type ToolExecutionApi } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	inEffectAt,
	type KindToolsDeclaration,
	MAKER_NOTE,
	makeWorkspaceAsAgents,
	type SessionObjects,
	topLevel,
	WORKSPACE_FROM,
	type SessionSettings as WorkerSettings,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { archiveOwnTool } from "./archive-own.ts";
import {
	AgentKind,
	DefaultsFields,
	LocationChoiceInputOrNull,
	LocationOrNull,
	ModelChoiceOrNull,
	SessionWorkspace,
	ViewOrNull,
} from "./contract.ts";
import { PlaceInput, placeOf } from "./place.ts";

/** What the session's tools read of the worker's settings: the main conversation the agent thing names. */
type Followed = RegistryValue<WorkerSettings | undefined | null>;

/** The session kind's tools (`make`, `config`, `configure`), `settings` the worker's (the main conversation's). */
export function sessionToolsOf(settings: Followed): KindToolsDeclaration {
	return {
		description:
			"Sessions: places with an agent of their own; make one in a workspace, read and change your own settings or another session's (config, configure), archive your own.",
		tools: ({ here, agent }) => [
			makeSession(here),
			readSession(here, agent, settings),
			editSession(here, agent, settings),
			archiveOwnTool(here),
		],
	};
}

/** The main conversation the worker's settings name, once they are known (a worker without them: refused). */
async function mainOf(settings: Followed, ctx: Ctx<PiRoamPrincipal>): Promise<ConversationKey> {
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
			"makes it Private (only people given a role in it, and Admins from above, see it), which needs your Admin " +
			"at the workspace, also when `shared` is left out and the nearest session defaults keep it unshared: " +
			`without Admin there, pass \`shared: true\` (or ask for Admin there: ${agentTool(Workspace.name, "ask-elevation")}). ` +
			"Left out, `shared`, " +
			'`model` and `location` follow the nearest session defaults. `location`: `{ kind: "folder", location: ' +
			'{ machine, folder } }`, or `{ kind: "scratch", machine }` (a new empty folder made for it on that ' +
			"machine); `null` is a scratch folder on This device. Its own agents wait for a person's message. " +
			`Answers \`{ session }\`. ${MAKER_NOTE}`,
		parameters: obj({
			workspace: WorkspaceId,
			name: str({ min: 1, max: 200 }),
			model: opt(ModelChoiceOrNull),
			location: opt(LocationChoiceInputOrNull),
			shared: opt(bool()),
		}),
		structuredOutputSchema: obj({ session: SessionId }),
		execute: async ({ workspace, name, ...input }, _api, context) => {
			const made = await chord(
				(ctx) => makeWorkspaceAsAgents(here, workspace, SessionWorkspace, { name, input }, ctx),
				context,
			).catch((error: unknown) => {
				throw withSharedHint(error);
			});
			return answered({ session: sessionOf(made) });
		},
	});
}

/**
 * `error` with the fix for a Private session refused for want of Admin (the nearest defaults' unshared, or `shared:
 * false`): pass `shared: true`, or ask for an elevation; any other refusal as it came.
 */
function withSharedHint(error: unknown): unknown {
	if (!isChordError(error) || error.code !== "forbidden") return error;
	// A things layer refusal's details carry the message people read; its namespace and key name the refusal.
	const message = (error.details as { readonly message?: MessageData } | undefined)?.message;
	if (message?.namespace !== thingsMessages.namespace || message.key !== "makePrivateNeedsAdmin") return error;
	return forbidden(
		`${error.message}; pass \`shared: true\` to make it shared (or ask for Admin there: ` +
			`${agentTool(Workspace.name, "ask-elevation")})`,
		{ message },
	);
}

/** A session's settings' fields: its name and the fields of Session defaults, its location the one it works in. */
const SETTINGS = {
	name: str(),
	model: ModelChoiceOrNull,
	location: LocationOrNull,
	shared: bool(),
	opensWith: ViewOrNull,
};

/** A session's settings as `config` answers them (see `SETTINGS`). */
const SessionSettings = obj(SETTINGS);

/** A session's settings (see `SessionSettings`). */
type SessionSettings = Static<typeof SessionSettings>;

/** What `config` and `configure` say a session's `model` and `location` are, once for both. */
const MODEL_AND_LOCATION =
	"`model` (provider, model, thinking) and `location` (machine, folder) are the calling conversation's own, else the " +
	"session's";

/** Where `config`'s and `configure`'s `session` comes from, as its description says it. */
const SESSION_FROM = `a row of ${agentTool(Workspace.name, "workspaces")} of kind \`${agentKind(SessionWorkspace.name)}\``;

/** `config`: the calling session's settings, or another session's (`session`). */
function readSession(here: SessionObjects["here"], agent: SessionObjects["agent"], settings: Followed) {
	return defineTool({
		name: "config",
		description:
			"Reads your session's settings: `name`, `model`, `location`, `shared` (false: Private) and `opensWith` (the " +
			`view it opens in, \`null\`: the place's); ${MODEL_AND_LOCATION}. ` +
			`\`session\` (the \`workspace\` of ${SESSION_FROM}) reads that session's instead, its \`model\` and ` +
			"`location` its main conversation's, else its default (needs Read there: Viewer).",
		parameters: obj({ session: opt(WorkspaceId) }),
		structuredOutputSchema: SessionSettings,
		replay: "safe",
		execute: async ({ session }, api, context) =>
			answered(
				await chord(async (ctx) => {
					if (session !== undefined && session !== here.info.value.workspace) {
						const other = await otherSession(here, session, ctx);
						return settingsOf(other.place, other.agent, other.main, other.main, ctx);
					}
					return settingsOf(here, agent, conversationKey(api.conversationId), await mainOf(settings, ctx), ctx);
				}, context),
			),
	});
}

/**
 * Session `here`'s settings as conversation `conversation` has them: its own model and location, else the main
 * conversation's, else the session's (`agent`'s row; a conversation's `null` follows its owner again).
 */
async function settingsOf(
	here: SessionObjects["here"],
	agent: SessionObjects["agent"],
	conversation: ConversationKey,
	main: ConversationKey,
	ctx: Ctx<PiRoamPrincipal>,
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

/** What `configure` answers: the settings as written, and when they apply. */
const Edited = obj({ ...SETTINGS, note: str() });

/** What `configure` answers (see `Edited`). */
type Edited = Static<typeof Edited>;

/** `configure`: the calling session's settings, or another session's (`session`), those given changed, the others kept. */
function editSession(here: SessionObjects["here"], agent: SessionObjects["agent"], settings: Followed) {
	return defineTool({
		name: "configure",
		description:
			"Changes your session's settings: the fields you give change, the others stay (the fields of `config`). As " +
			"the main agent, `model` and `location` change the session (new " +
			"conversations start with them) and your conversation; as a subagent, only your own, and the session's other " +
			"settings are not yours to change. `location`: `folder`, a full path, and `machine`, a machine's id or a name " +
			"exactly one machine here has (left out: the one you work on; needs Work there). `location: null`: as a " +
			"subagent you work where the agent that spawned you works again; as the main agent the session and your " +
			"conversation then work nowhere (no folder: file tools and commands cannot run), and so do new conversations " +
			"and subagents without a location of their own. `model` takes a model's " +
			`\`provider\` and \`model\` (a mentioned model's, \`<mention type="pi__providers__model" …>\`, or a row of ` +
			`${agentTool(ModelProviderV2.name, "models")}) with a \`thinking\` level; \`thinking\` alone changes only ` +
			"the level of the model you run on now (a mentioned level's `level`); a model that thinks less uses its " +
			"nearest level. To change model and level, give both in one call. `name` renames the session; " +
			"`shared: false` makes it Private (needs Share, Admin). Change only what you were asked to; a mention alone " +
			"is no request to switch. Model and location apply at once: from your next tool call (later calls of the same " +
			"script too) and your next request. As the main agent, `session` (the `workspace` of " +
			`${SESSION_FROM}) changes that session instead, as a person would: its model and location are its main ` +
			"conversation's and its default (needs Configure there, Editor; a `location`'s machine one of that session's, " +
			"needing Work for you and its agents; `thinking` alone changes the level of its model), its name and " +
			"`opensWith` need Rename there, `shared` Share; they apply from its next request or tool call. Answers the " +
			`settings as written and \`note\`: from when; ${MODEL_AND_LOCATION}.`,
		parameters: obj({
			session: opt(WorkspaceId),
			name: opt(str({ min: 1, max: 200 })),
			...DefaultsFields,
			location: opt(PlaceInput),
			thinking: opt(ThinkingLevel),
		}),
		structuredOutputSchema: Edited,
		execute: async ({ session, ...edit }, api, context) => {
			const { name, model, location, shared, opensWith, thinking } = edit;
			if ([name, model, location, shared, opensWith, thinking].every((field) => field === undefined))
				throw invalid(
					"args",
					"sessions: configure takes at least one of name, model, thinking, location, shared, opensWith",
				);
			const other = session !== undefined && session !== here.info.value.workspace ? session : undefined;
			// The session's own fields, and another session, are the top-level conversations' (the main one, a branch of
			// the session's tree).
			if (
				(other !== undefined || [name, shared, opensWith].some((field) => field !== undefined)) &&
				!(await topLevel(api, context))
			)
				throw forbidden(
					"sessions: a subagent changes only its own model and location; the session is your owner's",
				);
			if (other !== undefined)
				return answered(await chord(async (ctx) => editOther(here, other, edit, ctx), context));
			const conversation = conversationKey(api.conversationId);
			// The model a thinking level alone keeps: the one the calling conversation runs on now.
			const chosen = model === undefined && thinking !== undefined ? await runningChoice(api, context) : model;
			const written = await chord(
				async (ctx) =>
					applyEdit(
						here,
						agent,
						{ conversation, main: await mainOf(settings, ctx) },
						{ name, model: withThinking(chosen, thinking), location, shared, opensWith },
						"this session",
						ctx,
					),
				context,
			);
			const note =
				written.movedTo === undefined
					? "Settings written; a model or location applies from your next tool call or request."
					: `You work in ${written.movedTo.folder} on ${written.movedTo.machine} from your next tool call or request.`;
			return answered({ ...written.settings, note });
		},
	});
}

/** An edit as the tool takes it: the fields given, `thinking` a level alone or with `model`. */
type EditArgs = Edit & { readonly thinking?: ModelChoice["thinking"] | undefined };

/**
 * Writes `configure` on session `session` (not the calling one) through its `Workspace` and agent thing held as the agents
 * for this call: its main conversation's choices, which are its default too, and its own fields (see the file's head).
 * Refused alike where the agents have no role (`noPlace`), and where it is no session or they aren't let in on its agent
 * thing.
 */
async function editOther(
	here: SessionObjects["here"],
	session: WorkspaceId,
	{ thinking, ...edit }: EditArgs,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Edited> {
	const { place, agent, main } = await otherSession(here, session, ctx);
	// A level alone keeps the model the session's main conversation runs on now: read once, with the rest it answers.
	const written = await applyEdit(
		place,
		agent,
		{ conversation: main, main },
		edit.model === undefined && thinking !== undefined
			? { ...edit, level: thinking }
			: { ...edit, model: withThinking(edit.model, thinking) },
		`session ${session}`,
		ctx,
	);
	const note =
		written.movedTo === undefined
			? `Settings of session ${session} written; a model or location applies from its next tool call or request.`
			: `Session ${session} works in ${written.movedTo.folder} on ${written.movedTo.machine} from its next tool ` +
				"call or request.";
	return { ...written.settings, note };
}

/**
 * Session `session`'s `Workspace`, its agent thing and its main conversation, held as the agents for this call (`here`
 * the calling session's, which `session` is not); refused alike where they have no role (`noPlace`, by `inEffectAt`),
 * and where it is no session or they aren't let in on its agent thing (`noSession`).
 */
async function otherSession(here: SessionObjects["here"], session: WorkspaceId, ctx: Ctx<PiRoamPrincipal>) {
	// The session's own agent thing: one lives in each session, and none comes down to one (no workspace holds one).
	const agent = await inEffectAt(here, session, AgentKind, ctx);
	const place = await ctx.get(Workspace, { workspace: session });
	if (agent === undefined || place.info.value.kind !== SessionWorkspace.name) throw noSession(session);
	// A's answer of its main conversation (it has one once its row is read).
	const main = (await until(agent.main, (key) => key !== null, ctx))!;
	return { place, agent, main };
}

/** `chosen` with thinking level `thinking`, when both are given. */
function withThinking(
	chosen: ModelChoice | null | undefined,
	thinking: ModelChoice["thinking"] | undefined,
): ModelChoice | null | undefined {
	return thinking === undefined || chosen === undefined || chosen === null ? chosen : { ...chosen, thinking };
}

/**
 * An edit as `applyEdit` writes it: the fields given, `model` the whole choice (a level alone made whole), or `level`
 * alone: the model the settings it reads first name, at that level (another session's, whose running model the caller
 * doesn't know).
 */
type Edit = {
	readonly name?: string | undefined;
	readonly model?: ModelChoice | null | undefined;
	readonly level?: ModelChoice["thinking"] | undefined;
	readonly location?: { readonly folder: string; readonly machine?: string | undefined } | null | undefined;
	readonly shared?: boolean | undefined;
	readonly opensWith?: ViewId | null | undefined;
};

/** What `applyEdit` wrote: the settings as written, and where the conversation works now when it moved somewhere. */
type Written = {
	readonly settings: SessionSettings;
	readonly movedTo: { readonly folder: string; readonly machine: string } | undefined;
};

/**
 * Writes `configure` on session `here` and its agent thing `agent` for conversation `conversation` (the main one also writes
 * the session's model and location), each field through the method that owns it, once every tick it needs is granted
 * now (`which` names the session in a refusal); answers the settings as written and where it works when it moved.
 */
async function applyEdit(
	here: Reference<typeof Workspace>,
	agent: SessionObjects["agent"],
	{ conversation, main }: { readonly conversation: ConversationKey; readonly main: ConversationKey },
	edit: Edit,
	which: string,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Written> {
	const { name, location, shared, opensWith } = edit;
	// Every tick first, from the references now: nothing is written when one is missing.
	const configure =
		edit.model === undefined && edit.level === undefined && location === undefined
			? undefined
			: (withTicks(agent, "configure") ?? refuse(`choose ${which}'s model or location`, "Configure"));
	const rename =
		name === undefined && opensWith === undefined
			? undefined
			: (withTicks(here, "rename") ?? refuse(`rename ${which}`, "Rename"));
	const share =
		shared === undefined
			? undefined
			: (withTicks(here, "share") ?? refuse(`make ${which} shared or Private`, "Share (Admin)"));
	const before = await settingsOf(here, agent, conversation, main, ctx);
	const model = edit.level === undefined ? edit.model : withThinking(before.model ?? noModel(which), edit.level);
	const to =
		location === undefined
			? undefined
			: location === null
				? NOWHERE
				: await placeOf(here, location, before.location, ctx);
	// The writes the server checks most come first: a model the providers don't offer, Work on a machine. The main
	// conversation's model is the session's default too, in the same commit (the store's rule, as for a move).
	if (configure !== undefined && model !== undefined) await configure.setModel({ conversation, model }, ctx);
	const moved =
		configure !== undefined && to !== undefined
			? await configure.moveLocation({ conversation, location: to.location }, ctx)
			: undefined;
	if (rename !== undefined && name !== undefined) await rename.setName({ name }, ctx);
	if (rename !== undefined && opensWith !== undefined)
		await rename.setOpensWith({ opensWith: opensWith === null ? null : { kind: "view", view: opensWith } }, ctx);
	if (share !== undefined && shared !== undefined) await share.setPrivate({ private: !shared }, ctx);
	return {
		settings: {
			name: name ?? before.name,
			model: model === undefined ? before.model : model,
			location: moved === undefined ? before.location : moved,
			shared: shared ?? before.shared,
			opensWith: opensWith === undefined ? before.opensWith : opensWith,
		},
		movedTo:
			to === undefined || moved === undefined || moved === null
				? undefined
				: { folder: moved.folder, machine: to.name },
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

/** The refusal of `session` as another session to edit: one for no session and one whose agents they can't reach. */
function noSession(session: WorkspaceId): never {
	throw forbidden(`sessions: ${session} is no session whose settings you can reach (${SESSION_FROM})`, {
		message: thingsMessages.message("notReachable"),
	});
}

/** The refusal of a level alone for `which` session, which has no model yet. */
function noModel(which: string): never {
	throw invalid("args", `sessions: ${which} has no model yet: give \`model\``);
}
