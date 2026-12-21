// The sessions plugin's own names, which its facets share: not its public API (its contract files), so no other plugin
// imports them.

import {
	arr,
	bool,
	type EpochMs,
	evolve,
	FolderPath,
	int,
	KindName,
	listOf,
	lit,
	method,
	nul,
	obj,
	opt,
	QuestionDelivery,
	Server,
	Session,
	SessionId,
	SessionRequestDelivery,
	SessionRequestDeliveryResult,
	SessionRequestDeliveryV2,
	SessionRequestDeliveryV3,
	type Static,
	str,
	ThingId,
	union,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { ConversationInfo, ConversationSetting, LocationOrNull, ModelChoiceOrNull, RunState } from "./contract.ts";
import { sessionsPlugin } from "./plugin.ts";

/**
 * What a whole report carries: the main conversation's run, the conversations with work in the foreground (`busy`),
 * every reported conversation, the newest message's (an input or a final answer, never a run's step) and the newest
 * answer's times over the top-level conversations, the next wake (`null`: none), and `active` (see
 * `OpenHarness.active`).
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
	active: bool(),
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
	active: opt(bool()),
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
 * The name the main conversation's row has (`ConversationInfo`'s `name`): `setMain`'s, and the worker's reports'; no
 * subagent takes it (`addAgent` refuses it).
 */
export const MAIN_NAME = "main";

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
 * agent thing's row is there), each conversation's own choices (`choices`, whole) and the archived subagents' keys
 * (`archived`), and its reports, fenced by the
 * worker's incarnation and `seq`. A report's count is the worker's own: `busy` the reported conversations with a run,
 * the main one included; a conversation's run changing names it in `conversations`, and the main one's is `run` too.
 * `naming`: the session waits for its first message to name it (made with a stand-in name, not named yet); `name`
 * names it so, renaming it while it still has its stand-in, and then it waits no more. `archive` archives the session
 * as its agents' own act (`archive-own.ts`), refused unless their role in the session gives them Move there (Editor).
 */
export const OwnAgent = sessionsPlugin.remote("own-agent", {
	// The worker and the server restart together (an older holder waits `contract_mismatch`).
	version: 7,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		settings: union([FollowedSettings, nul()]),
		choices: listOf(ConversationSetting),
		archived: listOf(ConversationKey),
		naming: bool(),
	},
	methods: {
		report: method(Report, ReportAnswer),
		// The name the first message gives: at most 100 characters (`nameFrom`), within a name's bounds; `""`: none
		// (the session keeps its stand-in).
		name: method(obj({ name: str({ max: 200 }) })),
		archive: method(obj({})),
	},
});

/**
 * One thing the session's agent party is given, as `AgentThings` lists it: its id, kind, the interface its kind
 * implements, how far above (`depth`), and its place in the list's order (`level`, `-depth`: an ordered member sorts
 * ascending only, and no step maps its rows before the list, so the one fact crosses twice; the list is the worker's,
 * a few rows).
 */
export const GivenRow = obj({
	thing: ThingId,
	kind: KindName,
	implements: KindName,
	depth: int({ min: 0 }),
	level: int({ max: 0 }),
});

/** A given thing as `AgentThings` lists it (see `GivenRow`). */
export type GivenRow = Static<typeof GivenRow>;

/**
 * What session `session`'s agent party is given there, nearest last (by depth, then id), for its worker only: what the
 * worker's holding holds. A list: a change of one thing's answer tells that row alone.
 */
export const AgentThings = sessionsPlugin.remote("agent-things", {
	version: 2,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { things: listOf(GivenRow) },
});

export const QuestionDeliveries = sessionsPlugin.remote("deliveries", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: { deliver: method(QuestionDelivery, SessionRequestDeliveryResult) },
});

/** The server's request deliveries to the worker owning the destination conversation, version 2. */
const RequestDeliveriesV2 = evolve(QuestionDeliveries, (e) => e.args("deliver", SessionRequestDeliveryV2));

/**
 * Version 3: an elevation's end to the conversation the server chose for it; `main`, the session's main conversation
 * now, what the server chooses for an elevation's end before its first try.
 */
const RequestDeliveriesV3 = evolve(RequestDeliveriesV2, (e) =>
	e.args("deliver", SessionRequestDeliveryV3).addMethod("main", obj({}), ConversationKey),
);

/**
 * The server's deliveries to a session's worker: a request's entries and settlements to their conversation, an
 * elevation's end to the conversation the server chose for it, a `notice: false` request's settlement to the task that
 * raised it (`wake`, version 4); `main`, the session's main conversation now.
 */
export const RequestDeliveries = evolve(RequestDeliveriesV3, (e) => e.args("deliver", SessionRequestDelivery));

/**
 * The person's recent folders on machine `machine` (the folder picker's Recent: folders of sessions they made or moved
 * there), newest first, at most five (the table keeps no more); for a person only, theirs from the admission. A list:
 * a use moves its folder alone.
 */
export const RecentFolders = sessionsPlugin.remote("recent-folders", {
	version: 3,
	params: { machine: MachineId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { folders: listOf(FolderPath) },
});
