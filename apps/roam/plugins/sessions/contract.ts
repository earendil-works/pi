// The sessions plugin's contract (`@earendil-works/pi-roam/v1/sessions`, target §9, §20): the agent thing and session kind.
// The objects between a session's worker and the server and a person's recent folders are the plugin's own (`own.ts`).

import type { EntryId } from "@earendil-works/pi-durable";
import {
	admin,
	arr,
	bool,
	bytes,
	defineSummary,
	EpochMs,
	editor,
	type IdOf,
	int,
	type JsonValue,
	listOf,
	lit,
	map,
	method,
	NO_TIME,
	nul,
	obj,
	oneOf,
	opt,
	PersonId,
	participant,
	Server,
	Session,
	SessionId,
	type Static,
	str,
	union,
	unknown,
	ViewId,
	viewer,
	whileFollowed,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import {
	ConversationKey,
	InputAuthor,
	Location,
	LocationInput,
	ModelChoice,
	SentMention,
	ToolsAllowlist,
} from "@earendil-works/pi-roam/v1/harness";
import { defineMentionType, MentionPart, type MentionTypeName } from "@earendil-works/pi-roam/v1/mentions";
import { messages } from "./messages.ts";
import { sessionsPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations`) and its words another plugin's look shows (the
// coding app's working mark: the sessions mark's own name for the state).
export { messages } from "./messages.ts";

/** A model choice, or none (`null`: no model chosen). */
export const ModelChoiceOrNull = union([ModelChoice, nul()]);

/** A model choice, or none (see `ModelChoiceOrNull`). */
export type ModelChoiceOrNull = Static<typeof ModelChoiceOrNull>;

/** A location, or none (`null`: the conversation works nowhere). */
export const LocationOrNull = union([Location, nul()]);

/** A location, or none (see `LocationOrNull`). */
export type LocationOrNull = Static<typeof LocationOrNull>;

/** A location as a request names it (`LocationInput`: the server places it at the write), or none. */
export const LocationInputOrNull = union([LocationInput, nul()]);

/** A location as a request names it, or none (see `LocationInputOrNull`). */
export type LocationInputOrNull = Static<typeof LocationInputOrNull>;

/**
 * Where new sessions work, as chosen (a session's make, its Defaults): a folder on a machine (`folder`), or a scratch
 * folder on a machine (`scratch`): a new empty folder made for each session at its make, in the machine's scratch
 * root (`machineScratch`), named by the session's id.
 */
export const LocationChoice = union([
	obj({ kind: lit("folder"), location: Location }),
	obj({ kind: lit("scratch"), machine: MachineId }),
]);

/** Where new sessions work, as chosen (see `LocationChoice`). */
export type LocationChoice = Static<typeof LocationChoice>;

/** A location choice, or the first one (`null`: a scratch folder on This device, found at the make). */
export const LocationChoiceOrNull = union([LocationChoice, nul()]);

/** A location choice, or the first one (see `LocationChoiceOrNull`). */
export type LocationChoiceOrNull = Static<typeof LocationChoiceOrNull>;

/** A location choice as a request names it (`LocationChoice`, a folder as typed: the server places it at the write). */
export const LocationChoiceInput = union([
	obj({ kind: lit("folder"), location: LocationInput }),
	obj({ kind: lit("scratch"), machine: MachineId }),
]);

/** A location choice as a request names it (see `LocationChoiceInput`). */
export type LocationChoiceInput = Static<typeof LocationChoiceInput>;

/** A location choice as a request names it, or the first one (`null`: a scratch folder on This device). */
export const LocationChoiceInputOrNull = union([LocationChoiceInput, nul()]);

/** A location choice as a request names it, or the first one (see `LocationChoiceInputOrNull`). */
export type LocationChoiceInputOrNull = Static<typeof LocationChoiceInputOrNull>;

/**
 * Durable's compaction policy, each field optional (a conversation's own replaces the run settings' field): the token
 * counts integers of 0 or more, as Durable's `configure()` takes them (it throws a `RangeError` for anything else).
 */
const POLICY = {
	enabled: opt(bool()),
	reserveTokens: opt(int({ min: 0 })),
	keepRecentTokens: opt(int({ min: 0 })),
	backgroundTokens: opt(int({ min: 0 })),
};

/**
 * A conversation's own compaction (Durable's `CompactionSettings`), checked at the wire: the policy, and overrides by
 * exact `"provider/modelId"`.
 */
export const CompactionSettings = obj({ ...POLICY, modelOverrides: opt(map(obj(POLICY))) });

/** A conversation's own compaction (see `CompactionSettings`). */
export type CompactionSettings = Static<typeof CompactionSettings>;

/** A conversation's own compaction: one chosen, or cleared (`null`: back to the run settings). */
export const CompactionOrNull = union([CompactionSettings, nul()]);

/** What a busy conversation does now: generating, running tools (by name), compacting, or other work. */
export const Step = union([
	obj({ kind: lit("thinking") }),
	obj({ kind: lit("tools"), names: arr(str()) }),
	obj({ kind: lit("compacting") }),
	obj({ kind: lit("working") }),
]);

/** A busy conversation's work: when its run started, its tool rounds so far (`pi.live.run.turns`), its step. */
export const Work = obj({ startedAt: int<EpochMs>({ min: 0 }), rounds: int({ min: 0 }), step: Step });

/**
 * A conversation's run, from Durable's committed `pi.live` (spec §8.2), as the worker's reporter maps it: busy while a
 * run is set; failed or stopped (an abort: Stop) by the newest run's failure, its reason Durable's code
 * (`runFailure.reason`) and its detail the text that came with it; idle otherwise.
 */
export const RunState = union([
	obj({ kind: lit("busy"), work: opt(Work) }),
	obj({ kind: lit("failed"), reason: str({ max: 200 }), detail: opt(str()) }),
	obj({ kind: lit("stopped"), reason: opt(str({ max: 200 })) }),
	obj({ kind: lit("idle") }),
]);

/** A conversation's run (see `RunState`). */
export type RunState = Static<typeof RunState>;

/** A conversation's fields as a report says them (see `ConversationInfo`), shared with `SubagentRow`. */
const CONVERSATION_INFO = {
	conversation: ConversationKey,
	name: str({ max: 200 }),
	model: ModelChoiceOrNull,
	location: LocationOrNull,
	run: RunState,
	lastActivityAt: int<EpochMs>({ min: 0 }),
};

/**
 * One of the session's conversations as the worker reported it (the main one or a subagent's): its key, its name, the
 * model and location it uses, its run, and its newest entry's time.
 */
export const ConversationInfo = obj(CONVERSATION_INFO);

/** One of the session's conversations (see `ConversationInfo`). */
export type ConversationInfo = Static<typeof ConversationInfo>;

/**
 * One of the session's registered subagents (`AgentKind`'s `subagents`, `archivedSubagents`): its conversation as the
 * worker reports it (`ConversationInfo`, its name the registry's) and whether it was forked from the main conversation.
 */
export const SubagentRow = obj({ ...CONVERSATION_INFO, forked: bool() });

/** One of the session's registered subagents (see `SubagentRow`). */
export type SubagentRow = Static<typeof SubagentRow>;

/** A one-shot subagent's reply schema: a JSON Schema of an object, its `reply` tool's parameters. */
export const ReplySchema = map(unknown());

/**
 * One conversation's own choices: each absent when never set, `null` when cleared (it follows its owner, or the run
 * settings, again); `tools` a subagent's allowlist the main agent set (`null`: everything again); `name` (with
 * `forkedAt`, the entry of the main conversation a fork reads up to, and `reply`, a one-shot subagent's reply schema) a
 * subagent the main agent spawned: these rows are the session's registry of subagents.
 */
export const ConversationSetting = obj({
	conversation: ConversationKey,
	model: opt(ModelChoiceOrNull),
	location: opt(LocationOrNull),
	compaction: opt(CompactionOrNull),
	tools: opt(union([ToolsAllowlist, nul()])),
	name: opt(str({ min: 1, max: 200 })),
	forkedAt: opt(int<EntryId>({ min: 1 })),
	reply: opt(ReplySchema),
});

/** One conversation's own choices (see `ConversationSetting`). */
export type ConversationSetting = Static<typeof ConversationSetting>;

/**
 * Where a new session starts: a checked location (an asked one, the Defaults' preset, or This device's home resolved
 * at the make), or nowhere (no machine the maker may use). Version 2 to 5 of the agent kind's input.
 */
const StartLocationV2 = union([obj({ kind: lit("at"), location: Location }), obj({ kind: lit("nowhere") })]);

/**
 * Where a new session starts: a checked folder (`at`: an asked one or the Defaults' preset), a scratch folder made for
 * it at the make (`scratch`: asked, the preset, or the first choice, on This device), or nowhere (no machine the maker
 * may use).
 */
export const StartLocation = union([
	obj({ kind: lit("at"), location: Location }),
	obj({ kind: lit("scratch"), location: Location }),
	obj({ kind: lit("nowhere") }),
]);

/** Where a new session starts (see `StartLocation`). */
export type StartLocation = Static<typeof StartLocation>;

/**
 * A session's agent thing (target §9): one per session, a fixed thing made in the session's own make commit, owning
 * the session's data. Its state is given by no tick (anyone let in on it reads the agents, the model, the location,
 * the settings); Read sees the transcripts on the worker, Send writes to the agents (every message: a turn, a steering
 * message, a queued follow-up), Stop stops a run, and Configure chooses models, locations and compaction, each
 * including Read (an editing tick gives the reading one, target §3: nobody configures agents whose transcripts they
 * can't see).
 */
export const AgentKindV1 = sessionsPlugin.thing("agent", {
	version: 1,
	/** The session's resolved start values, named in the session's `making`. */
	input: obj({
		model: ModelChoiceOrNull,
		location: union([
			obj({ kind: lit("at"), location: Location }),
			obj({ kind: lit("ownFolder"), machine: str<MachineId>({ max: 200 }) }),
			obj({ kind: lit("nowhere") }),
		]),
	}),
	state: {
		/** The main conversation and the subagents' conversations, newest first, whole: what the worker reported. */
		conversations: listOf(ConversationInfo),
		/** The model new top-level conversations are made with. */
		model: ModelChoiceOrNull,
		/** Where new top-level conversations work. */
		location: LocationOrNull,
		/** Each conversation's own choices, whole; an entry goes when its conversation ends. */
		settings: listOf(ConversationSetting),
	},
	methods: {
		/**
		 * Chooses a conversation's model, or the session's default for new top-level conversations (no `conversation`).
		 */
		setModel: method(obj({ conversation: opt(ConversationKey), model: ModelChoiceOrNull })),
		/**
		 * Moves a conversation (`null`: it follows its owner again), or the session's default (no `conversation`), to the
		 * folder the machine places the one asked at; a move of the main conversation moves the session's default too, in
		 * the same write, from the one placing. Answers the location written.
		 */
		moveLocation: method(obj({ conversation: opt(ConversationKey), location: LocationInputOrNull }), LocationOrNull),
		/** Chooses a conversation's compaction (`null`: cleared, back to the run settings). */
		setCompaction: method(obj({ conversation: ConversationKey, compaction: CompactionOrNull })),
	},
	ticks: {
		read: { label: messages.message("tickRead"), for: "all", atLeast: viewer },
		// An editing tick gives the reading one (target §3): nobody writes to or configures agents whose transcripts
		// they can't see.
		// People's until agents may reach other sessions.
		send: { label: messages.message("tickSend"), for: "people", gives: ["read"], atLeast: participant },
		stop: { label: messages.message("tickStop"), for: "people", gives: ["read"], atLeast: participant },
		configure: {
			label: messages.message("tickConfigure"),
			for: "all",
			gives: ["read", "setModel", "moveLocation", "setCompaction"],
			atLeast: editor,
		},
	},
});

/**
 * Version 2: the input's start location is `at` or `nowhere` (no folder of its own per session: a session starts in
 * This device's home). The members are version 1's. Version 1 stores no input (it has no `made`), so nothing
 * migrates; from version 2 on, A's `made` stores its input with each pending make, so a later change to the input
 * must accept stored ones.
 */
export const AgentKindV2 = AgentKindV1.evolve((e) => e, {
	input: obj({ model: ModelChoiceOrNull, location: StartLocationV2 }),
});

/**
 * Version 3: the input's stand-in name (`standIn`: the make's name when its maker chose none, which the session's
 * first message replaces; absent or `""`: a name someone chose). Optional, so the inputs version 2's pending makes
 * stored still pass. The members are version 1's.
 */
export const AgentKindV3 = AgentKindV2.evolve((e) => e, {
	input: obj({ model: ModelChoiceOrNull, location: StartLocationV2, standIn: opt(str({ max: 200 })) }),
});

/**
 * A subagent the main agent spawned (its conversation, made on the worker), registered on A in one write with its first
 * choices: its name (unique in the session), the main conversation's entry a fork reads up to, its model, location and
 * tools (each left out: inherited), and a one-shot subagent's reply schema.
 */
const ADD_AGENT = {
	conversation: ConversationKey,
	name: str({ min: 1, max: 200 }),
	forkedAt: opt(int<EntryId>({ min: 1 })),
	model: opt(ModelChoiceOrNull),
	location: opt(LocationOrNull),
	tools: opt(union([ToolsAllowlist, nul()])),
	reply: opt(ReplySchema),
};

/** A subagent to register as stored (see `ADD_AGENT`): its location placed. */
export const AddAgent = obj(ADD_AGENT);

/** A subagent to register (see `AddAgent`). */
export type AddAgent = Static<typeof AddAgent>;

/** A subagent to register as the agents ask for it (`AddAgent`, its location as typed: the server places it). */
export const AddAgentInput = obj({ ...ADD_AGENT, location: opt(LocationInputOrNull) });

/** A subagent to register as the agents ask for it (see `AddAgentInput`). */
export type AddAgentInput = Static<typeof AddAgentInput>;

/**
 * Version 4 (target §9, "Who is main", "Subagents"): `main`, the session's main conversation (Durable's root for a new
 * session; `setMain` moves it, a switch of the session's tree; `null` while A's row is not read);
 * `addAgent`, a subagent spawned on the worker registered with its first choices (agents only); the archived subagents
 * (`archivedConversations`, the fold, followed only while watched; `conversations` keeps the others); `setTools`, a
 * subagent's tools allowlist (Configure, agents only: the main agent sets it, people are refused); `archiveAgent` (the
 * tick Archive, Participant and above, Stop's level: archiving stops work; never the main conversation). Older holders
 * read the members they know.
 */
export const AgentKindV4 = AgentKindV3.evolve(
	(e) =>
		e
			.addState("main", union([ConversationKey, nul()]))
			.addMethod("setMain", obj({ conversation: ConversationKey }), nul())
			.addMethod("addAgent", AddAgentInput, nul())
			.addState("archivedConversations", listOf(ConversationInfo))
			.addMethod("setTools", obj({ conversation: ConversationKey, tools: union([ToolsAllowlist, nul()]) }), nul())
			.addMethod("archiveAgent", obj({ conversation: ConversationKey, archived: bool() }), nul())
			.changeTick("configure", {
				gives: ["read", "setModel", "moveLocation", "setCompaction", "setTools", "setMain", "addAgent"],
			})
			.addTick("archive", { label: messages.message("tickArchive"), gives: ["read", "archiveAgent"] }),
	{ for: { archive: "all" }, atLeast: { archive: participant } },
);

/**
 * Version 5 (target §9, "Subagents"): the registered subagents as lists of their own, not archived and archived
 * (`subagents`, `archivedSubagents`: `SubagentRow`, newest first, each followed only while watched), so no page joins
 * the conversations with the registry; `archivedConversations` goes (`archivedSubagents` in its place; holders of
 * version 4 read it from there). The tick Spawn, the agents' only (Editor, as Configure), gives `addAgent` and
 * `setTools`: a person's Configure offers neither.
 */
export const AgentKindV5 = AgentKindV4.evolve(
	(e) =>
		e
			.addState("subagents", listOf(SubagentRow))
			.addState("archivedSubagents", listOf(SubagentRow))
			.removeState("archivedConversations")
			.changeTick("configure", { gives: ["read", "setModel", "moveLocation", "setCompaction", "setMain"] })
			.addTick("spawn", { label: messages.message("tickSpawn"), gives: ["read", "addAgent", "setTools"] }),
	{ for: { spawn: "agents" }, atLeast: { spawn: editor } },
);

/**
 * Version 6: the input's start location may be a scratch folder made for the session (`StartLocation`'s `scratch`),
 * which A's `made` keeps out of its maker's recent folders. A superset of version 5's, so the inputs its pending makes
 * stored still pass. The members are version 5's.
 */
export const AgentKind = AgentKindV5.evolve((e) => e, {
	input: obj({ model: ModelChoiceOrNull, location: StartLocation, standIn: opt(str({ max: 200 })) }),
});

/** A session's agent thing's id (see `AgentKind`). */
export type AgentThingId = IdOf<typeof AgentKind>;

/** A session's agent thing's id as a schema (see `AgentKind`). */
export const AgentThingId = str<AgentThingId>();

/**
 * Durable's root conversation's key (its id is always 1): a new session's main conversation, and that of every session
 * whose row `Agents` version 1 or 2 stored, or whose summary version 1 did (those name no main: theirs is the root).
 */
export const ROOT_MAIN = "1" as ConversationKey;

/** `SessionSummary`'s fields of version 1, before `main`. */
const SUMMARY_V1_FIELDS = {
	run: oneOf("idle", "busy", "failed", "stopped"),
	reason: opt(str({ max: 200 })),
	busy: int({ min: 0 }),
	answeredAt: int<EpochMs>({ min: 0 }),
};

/** `SessionSummary`'s version 1: what a migration reads. */
const SessionSummaryV1 = obj(SUMMARY_V1_FIELDS);

/**
 * What every list shows of a session (target §9, "The session's row facts"), to anyone who sees its row: nothing a tick
 * guards. `run`: the main conversation's run kind; `reason`: a failure's or a stop's reason (never its detail, which
 * may quote the transcript); `busy`: the conversations with work in the foreground; `answeredAt`: the time of the
 * newest final answer (a `pi.assistant` entry with no tool call and words or thinking, the transcript's answer with
 * its foot; a step of a run never moves it) over the session's top-level conversations, 0 before the first, which
 * only moves forward and moves with each new final answer the worker reports: a person's read mark
 * (`pi.sessions.read-at`, the newest answer's time they saw) below it makes the session unread; `main`: the main
 * conversation's key, what the session's screen shows first (version 2), so a page holds its conversation without
 * reading the agent thing first.
 */
export const SessionSummary = defineSummary({
	version: 2,
	schema: obj({ ...SUMMARY_V1_FIELDS, main: ConversationKey }),
	fields: ["run", "busy", "answeredAt"],
	// Version 1 stored no main: the root's, as every session's was until `setMain` (none called it then).
	migrate: (old) => ({ ...(old as Static<typeof SessionSummaryV1>), main: ROOT_MAIN }),
});

/** A session's summary (see `SessionSummary`). */
export type SessionSummary = Static<typeof SessionSummary.schema>;

/**
 * A person's read mark on a session (target §20, "Sessions in lists"): the time of the newest answer they have seen
 * there (the summary's `answeredAt` as the worker's clock wrote it, never the page's). Below the summary's
 * `answeredAt` the session is unread for them (`unread(ReadAt, SessionSummary.field("answeredAt"))` in a Selection,
 * `markOf` on the page); none stored (its fallback) is never unread. It only rises, so a stale device can't make an
 * answer unread again. Set only by what shows the session, as it shows it.
 */
export const ReadAt = sessionsPlugin.mark("read-at", int<EpochMs>({ min: 0 }), NO_TIME, { rises: true });

/** A view's id, or none (`null`: the workspace kind's first). */
export const ViewOrNull = union([ViewId, nul()]);

/**
 * A session (target §9): a leaf workspace with its own agents, made by people and by agents with Make; its make input
 * what the form may set (a field left out comes from the nearest session defaults; `location: null`: a scratch folder
 * on This device; `nameFromFirstMessage`: the make's name is a stand-in, which the session's first message replaces while the
 * session still has it), its agents may make the content kinds in it, and its rows' summary is `SessionSummary`. Its
 * data is its agent thing's (`AgentKind`), its fixed thing.
 */
export const SessionWorkspace = sessionsPlugin.workspace("session", {
	leaf: true,
	agent: true,
	make: { atLeast: editor },
	input: obj({
		shared: opt(bool()),
		model: opt(ModelChoiceOrNull),
		location: opt(LocationChoiceInputOrNull),
		opensWith: opt(ViewOrNull),
		nameFromFirstMessage: opt(bool()),
	}),
	summary: SessionSummary,
});

/** What a session mention names: a session, by id. */
export const SessionSubject = obj({ session: SessionId });

/** What a session mention names (see `SessionSubject`). */
export type SessionSubject = Static<typeof SessionSubject>;

/**
 * Sessions: the plugin's mention type (target §6, §18), so a message names another session ("as in @Fix login"); its
 * agents read the session's name and path where they have a role there.
 */
export const SessionMention = defineMentionType(sessionsPlugin.id("session"), SessionSubject);

/** The session defaults' fields (`SessionDefaults`'): also what Pi's take from the config files, as stored. */
export const SESSION_DEFAULTS_FIELDS = {
	model: ModelChoiceOrNull,
	location: LocationChoiceOrNull,
	shared: bool(),
	opensWith: ViewOrNull,
};

/**
 * What a new session starts with where nothing else is chosen: its model, its location (`LocationChoice`; `null`: a
 * scratch folder on This device), whether it is shared (people from above see it), the view it opens with (`null`: its
 * kind's first).
 */
export const SessionDefaults = obj(SESSION_DEFAULTS_FIELDS);

/** What a new session starts with (see `SessionDefaults`). */
export type SessionDefaults = Static<typeof SessionDefaults>;

/**
 * The defaults a Pi's one "Session defaults" thing starts with, and what a session starts with where none is found:
 * a new Override here starts from them where none is in effect.
 */
export const FIRST_DEFAULTS: SessionDefaults = { model: null, location: null, shared: true, opensWith: null };

/**
 * A change of session defaults (`setFields`): each field given replaces its own, each left out is kept; a location as
 * typed, which the server places.
 */
export const DefaultsFields = {
	model: opt(ModelChoiceOrNull),
	location: opt(LocationChoiceInputOrNull),
	shared: opt(bool()),
	opensWith: opt(ViewOrNull),
};

/** The session defaults as version 1 of their kind has them: a location (`null`: This device's home), no scratch. */
const SessionDefaultsV1 = obj({
	model: ModelChoiceOrNull,
	location: LocationOrNull,
	shared: bool(),
	opensWith: ViewOrNull,
});

/**
 * Session defaults (target §20, "Session defaults"): the nearest at or above a workspace gives what a new session made
 * there starts with. Read sees them (people and agents); Edit includes Read and changes the fields given (`setFields`,
 * merged in the store's commit: the page's form and the agents' tool alike; no whole-value setter): a person's at
 * Editor, the agents' only at Admin (a setup agent configures them, a session's own agents, Editor of their session,
 * don't: they change what agents do). A Pi has its one "Session defaults" thing; more are made in workspaces below
 * (Override here), by the same rungs, never in a session: nothing is made below one (`appliesOnlyBelow`).
 */
export const SessionDefaultsKindV1 = sessionsPlugin.thing("defaults", {
	version: 1,
	make: { atLeast: { people: editor, agents: admin } },
	override: true,
	// Read only when a session is made below the place one lives in: none is made in a session.
	appliesOnlyBelow: true,
	state: { defaults: SessionDefaultsV1 },
	methods: {
		// The fields given replace theirs in the store's commit, the others kept: two changes at once both hold.
		setFields: method(obj({ ...DefaultsFields, location: opt(LocationInputOrNull) }), SessionDefaultsV1),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["defaults"], atLeast: viewer },
		// An editing tick gives the reading one (target §3).
		edit: {
			label: messages.message("tickEdit"),
			gives: ["read", "setFields"],
			atLeast: { people: editor, agents: admin },
		},
	},
	// Placed by whoever builds them (a project's making places its folder in its parent; the page's form takes the
	// picker's folders): a fixed thing made with its workspace can't reach a machine from it before its commit.
	input: obj({ defaults: SessionDefaultsV1 }),
	seed: {
		name: "Session defaults",
		input: { defaults: { model: null, location: null, shared: true, opensWith: null } },
	},
});

/**
 * Version 2: the location is a `LocationChoice` (a folder, or a scratch folder made for each session; `null`: a
 * scratch folder on This device, no longer its home), in the values, `setFields` and the input. Version 1's holders
 * are refused (`defaults.ts` accepts none): a page and a worker load the newest kind with the server. The kind has no
 * `made`, so no pending make stored an input.
 */
export const SessionDefaultsKind = SessionDefaultsKindV1.evolve(
	(e) =>
		e.state("defaults", SessionDefaults).args("setFields", obj(DefaultsFields)).result("setFields", SessionDefaults),
	{
		input: obj({ defaults: SessionDefaults }),
		seed: { name: "Session defaults", input: { defaults: FIRST_DEFAULTS } },
	},
);

/** A session defaults thing's id (see `SessionDefaultsKind`). */
export type SessionDefaultsId = IdOf<typeof SessionDefaultsKind>;

/** A session defaults thing's id as a schema (see `SessionDefaultsKind`). */
export const SessionDefaultsId = str<SessionDefaultsId>();

/**
 * The session's worker's object the start pass holds to start it (the server only): answering it means the worker's
 * host is up.
 */
export const SessionStart = sessionsPlugin.remote("start", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: {},
});

/** Where an image's bytes are: a part of a committed entry's model message, or of a queued input. */
export const ImageRef = union([
	obj({ kind: lit("entry"), entry: int<EntryId>({ min: 1 }), message: int({ min: 0 }), part: int({ min: 0 }) }),
	obj({ kind: lit("queued"), item: int({ min: 1 }), part: int({ min: 0 }) }),
]);

/** Where an image's bytes are (see `ImageRef`). */
export type ImageRef = Static<typeof ImageRef>;

/**
 * An image part as the feed sends it, in place of pi-ai's `{ type: "image", data, mimeType }`: its type, where its
 * bytes are, and its size in pixels when its header says it (`null` otherwise), so a row lays it out before it loads.
 */
export type ImageReference = {
	readonly type: "image";
	readonly mimeType: string;
	readonly ref: ImageRef;
	readonly width: number | null;
	readonly height: number | null;
};

/** A page of entries before (or between) what a view holds, newest last, and whether more lie before it. */
export const EntriesPage = obj({ items: arr(unknown()), more: bool() });

/** A page of entries (see `EntriesPage`); its items are Durable's entries with images as references. */
export type EntriesPage = Static<typeof EntriesPage>;

/**
 * What `entries` takes: Durable's entry query (`minEntry` and `maxEntry` its `minEntryId` and `maxEntryId`: bounds
 * inclusive, ids from the entries a view holds) and how many: 100 at most: about 1 MB with long tool outputs, images
 * aside.
 */
export const EntriesQuery = obj({
	minEntry: opt(int<EntryId>({ min: 1 })),
	maxEntry: opt(int<EntryId>({ min: 1 })),
	order: opt(oneOf("ascending", "descending")),
	limit: int({ min: 1, max: 100 }),
});

/** What `entries` takes (see `EntriesQuery`). */
export type EntriesQuery = Static<typeof EntriesQuery>;

/** One part of a message to send: words, or a mention (sent in the said text as `@<label>`). */
export const SendPart = union([str({ max: 1_000_000 }), MentionPart]);

/** One part of a message to send (see `SendPart`). */
export type SendPart = Static<typeof SendPart>;

/**
 * How a message reaches an agent that is working (Durable's `whenBusy`): `steer`, the agent takes it at its next step,
 * before the run ends; `followUp`, it waits until the run ends, then starts the next one. To an agent that is not
 * working both start a run at once.
 */
export const WhenBusy = oneOf("steer", "followUp");

/** How a message reaches an agent that is working (see `WhenBusy`). */
export type WhenBusy = Static<typeof WhenBusy>;

/**
 * Whom a person's message goes to (chat mode, per person): `agent`, the conversation's agent, as every input; `people`,
 * the people in the session, as a chat message the agent doesn't act on (a `ChatEntry`), unless it mentions the
 * session's own agent (`@Pi`), which sends it to the agent. Either way a message the agent gets carries the chat it
 * hasn't heard yet (`ChatDigest`).
 */
export const SendTo = oneOf("agent", "people");

/** Whom a person's message goes to (see `SendTo`). */
export type SendTo = Static<typeof SendTo>;

/**
 * A message to send: its parts in order (words and mentions; the said text they make, at most `SAID_MAX` long and not
 * blank), how it reaches the agent while it works (`whenBusy`), whom it goes to (`to`, left out: the agent) and an id
 * the client chose (a retried send with the same id is taken once).
 */
export const Send = obj({
	parts: arr(SendPart, { min: 1, max: 1_000 }),
	whenBusy: WhenBusy,
	to: opt(SendTo),
	requestId: str({ min: 1, max: 200 }),
});

/**
 * A chat message's mention as the entry stores it: its type and subject as sent (never expanded: a page checks the
 * subject by its type's schema before it draws the chip), its label and where its words are in the said text.
 */
export type ChatMention = {
	readonly type: MentionTypeName;
	readonly subject: JsonValue;
	readonly label: string;
	readonly at: number;
	readonly end: number;
};

/**
 * A chat message's data (`ChatEntry`): its person, what they said with their mentions at their places, and when it
 * was sent. A stored format (entries are never migrated): only optional fields may join it.
 */
export type ChatData = {
	readonly author: { readonly kind: "person"; readonly person: PersonId; readonly name: string };
	readonly said: string;
	readonly mentions: ChatMention[];
	readonly sentAt: EpochMs;
};

/**
 * A person's message to the people in a session (chat mode): an entry of the conversation that carries no model
 * message, so the agent doesn't act on it; it reads it in the digest of the next input a person sends it. The transcript
 * draws it as that person's message.
 */
export const ChatEntry = sessionsPlugin.entry<ChatData>("chat");

/** How long the said text of a message may be, in UTF-16 units (a mention counts as `@<label>`). */
export const SAID_MAX = 1_000_000;

/** A queued message to take back: its queued item's id in Durable's `pi.inbox` (its submission's). */
export const Withdraw = obj({ item: int({ min: 1 }) });

/**
 * What a withdrawal came to: `withdrawn`, out of the queue for good; `gone`, not queued (the run took it, or a
 * Stop withdrew it), so nothing changed.
 */
export const Withdrawal = oneOf("withdrawn", "gone");

/**
 * A queued message of the caller's that a Stop withdrew, until one of their composers takes it back into the draft: its
 * queued item's id, its words and its mentions at their places.
 */
export const Returned = obj({ item: int({ min: 1 }), said: str(), mentions: arr(SentMention) });

/** A queued message of the caller's that a Stop withdrew (see `Returned`). */
export type Returned = Static<typeof Returned>;

/**
 * What a compaction asked by hand takes: what the summary should keep, in the asker's words (left out: Durable's own
 * summary), as long as a message may be.
 */
export const Compact = obj({ instructions: opt(str({ min: 1, max: SAID_MAX })) });

/** What a compaction asked by hand takes (see `Compact`). */
export type Compact = Static<typeof Compact>;

/**
 * The command a session's composer runs itself (`/compact [instructions]`, pi's): it asks for `compact` for a reader
 * with Configure and never reaches the agent. As pi's built-in commands win over prompt templates, a template of this
 * name is left out.
 */
export const COMPACT_COMMAND = "compact";

/**
 * One agent conversation of a session (the main one or a subagent's), on the session's worker, as the people let in on
 * the session's agent thing reach it: Durable's conversation view (`null` until it arrived, and for a key that is no
 * conversation of the session) with images as references, earlier pages and an image's bytes (Read), `submit` (Send:
 * every message, a turn, a steering message, a queued follow-up, a chat message to the people: `to`), `withdraw` (Send: a queued message taken back, only
 * by its sender), `returned` and `take` (Send: the caller's queued messages Stops withdrew, live, each taken back
 * into a draft once, on any device), `abort` (Stop), `compact` (Configure: the earlier context summarized now, the
 * summary placed at once when idle, else at the run's next step) and `cancelCompaction` (Stop: one running compaction
 * stopped by its task, `compaction-cancel.ts`). Its ticks are named like the agent thing's, so
 * `admitBySessionAccess` grants each one the caller's answer on A carries (Send, Stop and Configure include Read).
 * Images travel as references (`ImageReference`), never as bytes: a window of screenshots would weigh megabytes. The
 * transcript plugin draws it.
 */
export const AgentConversation = sessionsPlugin.remote("agent-conversation", {
	// An older holder waits `contract_mismatch` (a page from before reloads). 11: a send's `to` (chat mode).
	version: 11,
	params: { session: SessionId, conversation: ConversationKey },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: { view: unknown(), returned: whileFollowed(arr(Returned)) },
	methods: {
		entries: method(EntriesQuery, EntriesPage),
		image: method(ImageRef, bytes()),
		submit: method(Send),
		withdraw: method(Withdraw, Withdrawal),
		take: method(obj({ item: int({ min: 1 }) }), bool()),
		abort: method(),
		compact: method(Compact),
		// A running compaction's task id, as the view's `pi.live` lists it.
		cancelCompaction: method(obj({ task: int({ min: 1 }) })),
	},
	ticks: {
		read: { gives: ["view", "entries", "image"] },
		send: { gives: ["submit", "withdraw", "returned", "take"] },
		stop: { gives: ["abort", "cancelCompaction"] },
		configure: { gives: ["compact"] },
	},
});

/**
 * An input from server code to a session (`SessionControl.send`): the conversation (the main one when left out), the
 * text after the sender block, its author (who server code says sent it: a person only where it took them from their
 * own signed-in call), its own entry kind and data (left out: the harness's input entry), an id the caller chose (a
 * retry with the same author and id to the same conversation is placed once; one left out resolves to the main
 * conversation of the moment) and how it reaches an agent that works (`followUp` when left out).
 */
export const ServerInput = obj({
	conversation: opt(ConversationKey),
	text: str({ min: 1, max: SAID_MAX }),
	author: InputAuthor,
	entry: opt(obj({ kind: str({ min: 1, max: 200 }), data: unknown() })),
	requestId: str({ min: 1, max: 200 }),
	whenBusy: opt(oneOf("steer", "followUp")),
});

/** An input from server code to a session (see `ServerInput`). */
export type ServerInput = Static<typeof ServerInput>;

/**
 * What `SessionControl.answer` answers: whether the conversation works now, and the final answers (an assistant message
 * that ended its run with words) among the entries it read, oldest first, each with its words, its message's time and
 * the author of the input it followed (the newest input before it, also one older than the entries read; `null`: no
 * input before it).
 */
export const ControlAnswer = obj({
	state: oneOf("working", "idle"),
	answers: arr(obj({ text: str(), at: EpochMs, author: union([InputAuthor, nul()]) })),
});

/** What `SessionControl.answer` answers (see `ControlAnswer`). */
export type ControlAnswer = Static<typeof ControlAnswer>;

/** Which of a session's conversations `SessionControl.answer` and `stop` act on: the main one when left out. */
const ControlTarget = { conversation: opt(ConversationKey) };

/**
 * How far back `SessionControl.answer` looks, in entries: each input, assistant message, tool result and system entry
 * is one.
 */
export const ANSWER_ENTRIES_MAX = 100;

/**
 * What server code does to a session for others (target §6, "Inputs from server code"), served on the session's worker
 * for the server alone, which decided whom it acts for: `send` places an input through the harness's one way to start
 * work (`OpenHarness.submit`: ready, the session's work not ended, the sender block from `author`): a page's send, a
 * webhook's news, another session's agent's message; `answer` reads a conversation's newest final answers among its
 * newest `entries` entries (1 when left out), without a run; `stop` is a person's Stop (counted, people's queued
 * messages kept for their composers) when a run is under way as it looks, which stops whatever runs when it lands;
 * `{ stopped: false }` when none runs. Every call is refused once the session's work ended. A person's own message and
 * Stop go through `AgentConversation` instead, as the person.
 */
export const SessionControl = sessionsPlugin.remote("control", {
	// 2: an answer's `author`.
	version: 2,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: {
		send: method(ServerInput),
		answer: method(obj({ ...ControlTarget, entries: opt(int({ min: 1, max: ANSWER_ENTRIES_MAX })) }), ControlAnswer),
		stop: method(obj(ControlTarget), obj({ stopped: bool() })),
	},
});

/** A person who has a session open now: their id and name (as signed in). */
export const PresentPerson = obj({ person: PersonId, name: str() });

/** A person who has a session open now (see `PresentPerson`). */
export type PresentPerson = Static<typeof PresentPerson>;

/**
 * How many people a presence names by name (`SessionPresence.first`): an indicator's three faces of others, and the
 * reader, who may be one of the first.
 */
export const FIRST_HERE = 4;

/**
 * One conversation of session `session` as its composer shows it (target §18, `SessionComposer`), on the server, by
 * key: its model choice (its own, else the session's for the main conversation, else the model its worker reported for
 * another), its subagent's name (`null`: not a subagent), and whether it is an archived subagent. A change of another
 * conversation tells it nothing. For people's pages: a person let in on the session's agent thing (`SessionAccess`'s
 * answer, live) and the server hold it; no worker.
 */
export const ConversationChoice = sessionsPlugin.remote("conversation-choice", {
	version: 1,
	params: { session: SessionId, conversation: ConversationKey },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { model: ModelChoiceOrNull, name: union([str({ max: 200 }), nul()]), archived: bool() },
});

/**
 * Who has session `session` open now (target §9, "Who is here"), on the server: every page showing the session holds
 * it, and it says how many people hold it (`count`, each person once however many tabs) and the first `FIRST_HERE` of
 * them by name (`first`; the page leaves the reader out): a join or a leave sends its holders a number, and a face only
 * when the first ones change. Holding it is being here: nothing is stored, nothing is sent to say so, and a closed tab,
 * a dropped link or a lost access (a revoked invite, a removal) takes the person out. Anyone let in on the session's
 * agent thing (`SessionAccess`) holds it. Everyone by name is `SessionHere`'s. A page's reference never lingers
 * (`linger: false`): a reader who stops showing the session leaves at once.
 */
export const SessionPresence = sessionsPlugin.remote(
	"presence",
	{
		// Nothing stored: a page from before reloads.
		version: 2,
		params: { session: SessionId },
		hostAddress: () => Server(),
		admission: obj({}),
		state: { count: int({ min: 0 }), first: arr(PresentPerson, { max: FIRST_HERE }) },
	},
	{ linger: false },
);

/**
 * Everyone who has session `session` open now, by name, one whole list, live: held only while someone looks at it (the
 * Share sheet's Here now, which shows it whole: the people here are at most the people let in). Admitted as
 * `SessionPresence`; never lingering, as it.
 */
export const SessionHere = sessionsPlugin.remote(
	"here",
	{
		// A page from before reloads.
		version: 2,
		params: { session: SessionId },
		hostAddress: () => Server(),
		admission: obj({}),
		state: { list: listOf(PresentPerson) },
	},
	{ linger: false },
);
