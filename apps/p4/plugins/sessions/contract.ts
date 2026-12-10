// The sessions plugin's shared names (target §9, §20; `/v1` promises the kind and the data shapes): the agent thing
// (`pi.sessions.agent`: the session's agents, the rights over them, and the session's data, served from
// its own store), the session workspace kind with its rows' summary and its readers' read mark (`ReadAt`), a
// conversation's run as the worker reports it, where a session starts, and the objects between a session's worker and
// the server: `OwnAgent` (what the worker follows and reports), `AgentThings` (what the session's agent party is given)
// and `SessionStart` (what the start pass holds to start a worker), `AgentConversation`, one agent conversation on the
// session's worker (the transcript plugin draws it), and `RecentFolders`, a person's recent folders on a machine (the
// folder picker's Recent). Data only; every facet imports it.

import {
	admin,
	arr,
	bool,
	bytes,
	defineSummary,
	type EpochMs,
	editor,
	FolderPath,
	type IdOf,
	int,
	KindName,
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
	ThingId,
	union,
	unknown,
	ViewId,
	viewer,
} from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { ConversationKey, Location, ModelChoice, ToolsAllowlist } from "@earendil-works/p4/v1/harness";
import { MentionPart } from "@earendil-works/p4/v1/mentions";
import type { EntryId } from "@earendil-works/pi-durable";
import { messages } from "./messages.ts";
import { sessionsPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations-de`).
export { messages } from "./messages.ts";

/** A model choice, or none (`null`: no model chosen). */
export const ModelChoiceOrNull = union([ModelChoice, nul()]);

/** A model choice, or none (see `ModelChoiceOrNull`). */
export type ModelChoiceOrNull = Static<typeof ModelChoiceOrNull>;

/** A location, or none (`null`: the conversation works nowhere). */
export const LocationOrNull = union([Location, nul()]);

/** A location, or none (see `LocationOrNull`). */
export type LocationOrNull = Static<typeof LocationOrNull>;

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

/**
 * One of the session's conversations as the worker reported it (the main one or a subagent's): its key, its name, the
 * model and location it uses, its run, and its newest entry's time.
 */
export const ConversationInfo = obj({
	conversation: ConversationKey,
	name: str({ max: 200 }),
	model: ModelChoiceOrNull,
	location: LocationOrNull,
	run: RunState,
	lastActivityAt: int<EpochMs>({ min: 0 }),
});

/** One of the session's conversations (see `ConversationInfo`). */
export type ConversationInfo = Static<typeof ConversationInfo>;

/** A one-shot subagent's reply schema: a JSON Schema of an object, its `reply` tool's parameters. */
export const ReplySchema = map(unknown());

/**
 * One conversation's own choices: each absent when never set, `null` when cleared (it follows its owner, or the run
 * settings, again); `tools` a subagent's allowlist the main agent set (`null`: everything again); `name` (with `forkedAt`, the
 * entry of the main conversation a fork reads up to, and `reply`, a one-shot subagent's reply schema) a subagent the
 * main agent spawned: these rows are the session's registry of subagents.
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
 * at the make), or nowhere (no machine the maker may use).
 */
export const StartLocation = union([obj({ kind: lit("at"), location: Location }), obj({ kind: lit("nowhere") })]);

/** Where a new session starts (see `StartLocation`). */
export type StartLocation = Static<typeof StartLocation>;

/**
 * A session's agent thing (target §9): one per session, a fixed thing made in the session's own make commit, owning
 * the session's data. Its state is given by no tick (anyone let in on it reads the agents, the model, the location,
 * the settings); Read sees the transcripts on the worker, Send writes to the agents (every message: a turn, a steering
 * message, a queued follow-up), Stop stops a run, both including Read; Configure chooses models, locations and
 * compaction, without Read (the agents hold it by default, which must not open every session's transcripts to them).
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
		/** Moves a conversation (`null`: it follows its owner again), or the session's default (no `conversation`). */
		moveLocation: method(obj({ conversation: opt(ConversationKey), location: LocationOrNull })),
		/** Chooses a conversation's compaction (`null`: cleared, back to the run settings). */
		setCompaction: method(obj({ conversation: ConversationKey, compaction: CompactionOrNull })),
	},
	ticks: {
		read: { label: messages.message("tickRead"), for: "all", atLeast: viewer },
		// An editing tick gives the reading one (target §3): nobody writes to or configures agents whose transcripts they
		// can't see.
		// People's until agents may reach other sessions (ERNDL-726).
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
 * Version 2: the input's start location is `at` or `nowhere` (a folder of its own per session went: a session starts
 * in This device's home). The members are version 1's. Version 1 stored no input (it had no `made`), so nothing
 * migrates; from version 2 on, A's `made` stores its input with each pending make, so a later change to the input
 * must accept stored ones.
 */
export const AgentKindV2 = AgentKindV1.evolve((e) => e, {
	input: obj({ model: ModelChoiceOrNull, location: StartLocation }),
});

/**
 * Version 3: the input's stand-in name (`standIn`: the make's name when its maker chose none, which the session's
 * first message replaces; absent or `""`: a name someone chose). Optional, so the inputs version 2's pending makes
 * stored still pass. The members are version 1's.
 */
export const AgentKindV3 = AgentKindV2.evolve((e) => e, {
	input: obj({ model: ModelChoiceOrNull, location: StartLocation, standIn: opt(str({ max: 200 })) }),
});

/**
 * A subagent the main agent spawned (its conversation, made on the worker), registered on A in one write with its first
 * choices: its name (unique in the session), the main conversation's entry a fork reads up to, its model, location and
 * tools (each left out: inherited), and a one-shot subagent's reply schema.
 */
export const AddAgent = obj({
	conversation: ConversationKey,
	name: str({ min: 1, max: 200 }),
	forkedAt: opt(int<EntryId>({ min: 1 })),
	model: opt(ModelChoiceOrNull),
	location: opt(LocationOrNull),
	tools: opt(union([ToolsAllowlist, nul()])),
	reply: opt(ReplySchema),
});

/** A subagent to register (see `AddAgent`). */
export type AddAgent = Static<typeof AddAgent>;

/**
 * Version 4 (target §9, "Who is main", "Subagents"): `main`, the session's main conversation (Durable's root for a new
 * session; `setMain` moves it, a switch of the session's tree; `null` while A's row is not read);
 * `addAgent`, a subagent spawned on the worker registered with its first choices (agents only); the archived subagents (`archivedConversations`, the fold,
 * followed only while watched; `conversations` keeps the others); `setTools`, a subagent's tools allowlist (Configure,
 * agents only: the main agent sets it, people are refused); `archiveAgent` (the tick Archive, Participant and above,
 * Stop's level: archiving stops work; never the main conversation). Older holders read the members they know.
 */
export const AgentKind = AgentKindV3.evolve(
	(e) =>
		e
			.addState("main", union([ConversationKey, nul()]))
			.addMethod("setMain", obj({ conversation: ConversationKey }), nul())
			.addMethod("addAgent", AddAgent, nul())
			.addState("archivedConversations", listOf(ConversationInfo))
			.addMethod("setTools", obj({ conversation: ConversationKey, tools: union([ToolsAllowlist, nul()]) }), nul())
			.addMethod("archiveAgent", obj({ conversation: ConversationKey, archived: bool() }), nul())
			.changeTick("configure", {
				gives: ["read", "setModel", "moveLocation", "setCompaction", "setTools", "setMain", "addAgent"],
			})
			.addTick("archive", { label: messages.message("tickArchive"), gives: ["read", "archiveAgent"] }),
	{ for: { archive: "all" }, atLeast: { archive: participant } },
);

/** A session's agent thing's id (see `AgentKind`). */
export type AgentThingId = IdOf<typeof AgentKind>;

/** A session's agent thing's id as a schema (see `AgentKind`). */
export const AgentThingId = str<AgentThingId>();

/**
 * What every list shows of a session (target §9, "The session's row facts"), to anyone who sees its row: nothing a tick
 * guards. `run`: the main conversation's run kind; `reason`: a failure's or a stop's reason (never its detail, which
 * may quote the transcript); `busy`: the conversations with work in the foreground; `answeredAt`: the time of the
 * newest final answer (a `pi.assistant` entry with no tool call and words or thinking, the transcript's answer with
 * its foot; a step of a run never moves it) over the session's top-level conversations, 0 before the first, which
 * only moves forward and moves with each new final answer the worker reports: a person's read mark
 * (`pi.sessions.read-at`, the newest answer's time they saw) below it makes the session unread.
 */
export const SessionSummary = defineSummary({
	version: 1,
	schema: obj({
		run: oneOf("idle", "busy", "failed", "stopped"),
		reason: opt(str({ max: 200 })),
		busy: int({ min: 0 }),
		answeredAt: int<EpochMs>({ min: 0 }),
	}),
	fields: ["run", "busy", "answeredAt"],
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
 * what the form may set (a field left out comes from the nearest session defaults; `location: null`: This device's
 * home; `nameFromFirstMessage`: the make's name is a stand-in, which the session's first message replaces while the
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
		location: opt(LocationOrNull),
		opensWith: opt(ViewOrNull),
		nameFromFirstMessage: opt(bool()),
	}),
	summary: SessionSummary,
});

/**
 * What a new session starts with where nothing else is chosen: its model, its location (`null`: This device's home),
 * whether it is shared (people from above see it), the view it opens with (`null`: its kind's first).
 */
export const SessionDefaults = obj({
	model: ModelChoiceOrNull,
	location: LocationOrNull,
	shared: bool(),
	opensWith: ViewOrNull,
});

/** What a new session starts with (see `SessionDefaults`). */
export type SessionDefaults = Static<typeof SessionDefaults>;

/**
 * The defaults a Pi's one "Session defaults" thing starts with, and what a session starts with where none is found:
 * a new Override here starts from them where none is in effect.
 */
export const FIRST_DEFAULTS: SessionDefaults = { model: null, location: null, shared: true, opensWith: null };

/** A change of session defaults (`setFields`): each field given replaces its own, each left out is kept. */
export const DefaultsFields = {
	model: opt(ModelChoiceOrNull),
	location: opt(LocationOrNull),
	shared: opt(bool()),
	opensWith: opt(ViewOrNull),
};

/**
 * Session defaults (target §20, "Session defaults"): the nearest at or above a workspace gives what a new session made
 * there starts with. Read sees them (people and agents); Edit includes Read and changes the fields given (`setFields`,
 * merged in the store's commit: the page's form and the agents' tool alike; no whole-value setter): a person's at
 * Editor, the agents' only at Admin (a setup agent configures them, a session's own agents, Editor of their session,
 * don't: they change what agents do). A Pi has its one "Session defaults" thing; more are made in workspaces below
 * (Override here), by the same rungs.
 */
export const SessionDefaultsKind = sessionsPlugin.thing("defaults", {
	version: 1,
	make: { atLeast: { people: editor, agents: admin } },
	override: true,
	state: { defaults: SessionDefaults },
	methods: {
		// The fields given replace theirs in the store's commit, the others kept: two changes at once both hold.
		setFields: method(obj(DefaultsFields), SessionDefaults),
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
	input: obj({ defaults: SessionDefaults }),
	seed: { name: "Session defaults", input: { defaults: FIRST_DEFAULTS } },
});

/** A session defaults thing's id (see `SessionDefaultsKind`). */
export type SessionDefaultsId = IdOf<typeof SessionDefaultsKind>;

/** A session defaults thing's id as a schema (see `SessionDefaultsKind`). */
export const SessionDefaultsId = str<SessionDefaultsId>();

/**
 * What a whole report carries: the main conversation's run, the conversations with work in the foreground (`busy`),
 * every reported conversation, the newest message's and the newest answer's times over the top-level conversations,
 * and the next wake (`null`: none).
 */
const WholeReport = obj({
	kind: lit("whole"),
	seq: int({ min: 1 }),
	run: RunState,
	busy: int({ min: 0 }),
	conversations: arr(ConversationInfo),
	lastMessageAt: int<EpochMs>({ min: 0 }),
	answeredAt: int<EpochMs>({ min: 0 }),
	wakeAt: union([int<EpochMs>({ min: 0 }), nul()]),
});

/** What changed since the report before: each field only when it changed; `ended` the conversations that ended. */
const ChangesReport = obj({
	kind: lit("changes"),
	seq: int({ min: 1 }),
	run: opt(RunState),
	busy: opt(int({ min: 0 })),
	conversations: opt(arr(ConversationInfo)),
	ended: opt(arr(ConversationKey)),
	lastMessageAt: opt(int<EpochMs>({ min: 0 })),
	answeredAt: opt(int<EpochMs>({ min: 0 })),
	wakeAt: opt(union([int<EpochMs>({ min: 0 }), nul()])),
});

/** A report of the session's worker: whole (the first of a worker, and after `sendWhole`), or the changes. */
export const Report = union([WholeReport, ChangesReport]);

/** A report (see `Report`). */
export type Report = Static<typeof Report>;

/**
 * What a report did: applied; `sendWhole` (a new worker's first report, or a gap in `seq`: send a whole one); `behind`
 * (the current worker's report at or below the `seq` applied last, which it carries: its reporter restarted, a facet
 * reload, or lost the answer to a report the server applied; nothing written: go on after `seq` with a whole one);
 * `stale` (an older worker's: nothing written, stop); `gone` (the session's agent thing went).
 */
export const ReportAnswer = union([
	obj({ kind: lit("applied") }),
	obj({ kind: lit("sendWhole") }),
	obj({ kind: lit("behind"), seq: int({ min: 0 }) }),
	obj({ kind: lit("stale") }),
	obj({ kind: lit("gone") }),
]);

/** What a report did (see `ReportAnswer`). */
export type ReportAnswer = Static<typeof ReportAnswer>;

/**
 * The session's settings the worker follows: its main conversation, and the model and location new top-level
 * conversations get.
 */
export const FollowedSettings = obj({ main: ConversationKey, model: ModelChoiceOrNull, location: LocationOrNull });

/** The session's defaults the worker follows (see `FollowedSettings`). */
export type FollowedSettings = Static<typeof FollowedSettings>;

/**
 * Session `session`'s worker's object on the server (its worker only, while the session is a workspace of the World:
 * archived or removed, it is denied): what its agents follow, the session's defaults (`settings`, `null` until the
 * agent thing's row is there) and each conversation's own choices (`choices`, whole), and its reports, fenced by the
 * worker's incarnation and `seq`. A report's count is the worker's own: `busy` the reported conversations with a run,
 * the main one included; a conversation's run changing names it in `conversations`, and the main one's is `run` too.
 * `naming`: the session waits for its first message to name it (made with a stand-in name, not named yet); `name`
 * names it so, renaming it while it still has its stand-in, and then it waits no more.
 */
export const OwnAgent = sessionsPlugin.remote("own-agent", {
	// 2: `naming` and `name`; 3: the settings' `main` and the `archived` list. The worker and the server restart together (an older holder
	// waits `contract_mismatch`).
	version: 3,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		settings: union([FollowedSettings, nul()]),
		choices: listOf(ConversationSetting),
		archived: listOf(ConversationInfo),
		naming: bool(),
	},
	methods: {
		report: method(Report, ReportAnswer),
		// The name the first message gives: at most 100 characters (`nameFrom`), within a name's bounds; `""`: none (the
		// session keeps its stand-in).
		name: method(obj({ name: str({ max: 200 }) })),
	},
});

/** One thing the session's agent party is given: its id, kind, the interface its kind implements, how far above. */
export const GivenThing = obj({ thing: ThingId, kind: KindName, implements: KindName, depth: int({ min: 0 }) });

/** One thing the session's agent party is given (see `GivenThing`). */
export type GivenThing = Static<typeof GivenThing>;

/**
 * What session `session`'s agent party is given there, nearest last (by depth, then id), for its worker only: what the
 * worker's holding holds.
 */
export const AgentThings = sessionsPlugin.remote("agent-things", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { things: arr(GivenThing) },
});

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

/**
 * The person's recent folders on machine `machine` (the folder picker's Recent: folders of sessions they made or moved
 * there), newest first, at most five; for a person only, theirs from the admission.
 */
export const RecentFolders = sessionsPlugin.remote("recent-folders", {
	version: 1,
	params: { machine: str<MachineId>({ min: 1, max: 200 }) },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { folders: arr(FolderPath) },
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
 * inclusive, ids from the entries a view holds) and how many: 100 at most, one page as p2 measured it (about 1 MB with
 * long tool outputs, images aside).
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
 * A message to send: its parts in order (words and mentions; the said text they make, at most `SAID_MAX` long and not
 * blank) and an id the client chose (a retried send with the same id is taken once).
 */
export const Send = obj({ parts: arr(SendPart, { min: 1, max: 1_000 }), requestId: str({ min: 1, max: 200 }) });

/** How long the said text of a message may be, in UTF-16 units (a mention counts as `@<label>`). */
export const SAID_MAX = 1_000_000;

/** A queued message to take back: its queued item's id in Durable's `pi.inbox` (its submission's). */
export const Withdraw = obj({ item: int({ min: 1 }) });

/**
 * What a withdrawal came to: `withdrawn`, out of the queue for good; `gone`, no longer queued (the run took it, or a
 * Stop withdrew it), so nothing changed.
 */
export const Withdrawal = oneOf("withdrawn", "gone");

/**
 * One agent conversation of a session (the main one or a subagent's), on the session's worker, as the people let in on
 * the session's agent thing reach it: Durable's conversation view (`null` until it arrived, and for a key that is no
 * conversation of the session) with images as references, earlier pages and an image's bytes (Read), `submit` (Send:
 * every message, a turn, a steering message, a queued one), `withdraw` (Send: a queued message taken back, only by its
 * sender) and `abort` (Stop). Its ticks are named like the agent thing's, so `admitBySessionAccess` grants each one the
 * caller's answer on A carries (Send and Stop include Read).
 * Images travel as references (`ImageReference`), never as bytes: a window of screenshots would weigh megabytes. The
 * transcript plugin draws it; `/v1` re-exports it.
 */
export const AgentConversation = sessionsPlugin.remote("agent-conversation", {
	// 2: `submit` takes the message's parts (words and mentions), not its text. 3: `withdraw`. An older holder waits
	// `contract_mismatch` (a page from before reloads).
	version: 3,
	params: { session: SessionId, conversation: ConversationKey },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: { view: unknown() },
	methods: {
		entries: method(EntriesQuery, EntriesPage),
		image: method(ImageRef, bytes()),
		submit: method(Send),
		withdraw: method(Withdraw, Withdrawal),
		abort: method(),
	},
	ticks: {
		read: { gives: ["view", "entries", "image"] },
		send: { gives: ["submit", "withdraw"] },
		stop: { gives: ["abort"] },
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
 * Who has session `session` open now (target §9, "Who is here"), on the server: every page showing the session holds
 * it, and it says how many people hold it (`count`, each person once however many tabs) and the first `FIRST_HERE` of
 * them by name (`first`; the page leaves the reader out): a join or a leave sends its holders a number, and a face only
 * when the first ones change. Holding it is being here: nothing is stored, nothing is sent to say so, and a closed tab,
 * a dropped link or a lost access (a revoked invite, a removal) takes the person out. Anyone let in on the session's
 * agent thing (`SessionAccess`) holds it. Everyone by name is `SessionHere`'s.
 */
export const SessionPresence = sessionsPlugin.remote("presence", {
	// 2: `count` and `first` instead of everyone (`here`); nothing stored, a page from before reloads.
	version: 2,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { count: int({ min: 0 }), first: arr(PresentPerson, { max: FIRST_HERE }) },
});

/**
 * Everyone who has session `session` open now, by name, a page at a time (`more`), live: held only while someone looks
 * at the list (the Share sheet's Here now). Admitted as `SessionPresence`.
 */
export const SessionHere = sessionsPlugin.remote("here", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { list: listOf(PresentPerson) },
	methods: { more: method() },
});
