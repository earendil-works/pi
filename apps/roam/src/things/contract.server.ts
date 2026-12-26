// The things layer's contracts for server facets: the store (`ThingsStore`: every table's rows as named queries, and
// every write; trusted server code private to the things layer, it checks no caller), the promised server objects
// (`Things`: making and answers for server code of any plugin; `People`: persons' names, a facade over the store,
// ERNDL-1290; `OneThing`: a kind's seeded thing), `Gives` (what a workspace gives one caller, what every thing's
// admission derives from), the registry the store hands its World to admissions through (`AccessHandles`, decision 84),
// the kinds' and workspace kinds' data and their hooks (`ThingKinds`, `WorkspaceKinds`, `KindHooks`), the interfaces'
// owner registrations (`ThingInterfaces`), the records plugins bind to things (`ThingRecords`) and their owners' steps
// for a deleted thing (`ThingCleanups`), the plugins' steps for removed persons (`PersonsRemoved`), their handlers of
// archived, restored and removed workspaces (`WorkspaceChanges`), whether a caller is
// an owner (`OwnerAccess`, behind `admitOwner`), and for kinds whose calls or streams name another thing what a
// workspace gives a caller (`givesTo`) and a stream's hold on it (`abortWhen`, `abortWhenLost`).

import {
	type AdmitSelf,
	arr,
	type Brand,
	bool,
	CallerKey,
	type Context,
	type Contract,
	type Ctx,
	constant,
	EpochMs,
	type FollowAttachment,
	type FollowObserver,
	GroupId,
	int,
	type JsonValue,
	KindName,
	lit,
	MessageSchema,
	map,
	method,
	type NativeWatchable,
	nul,
	num,
	type OrderedValueObserver,
	obj,
	oneOf,
	opt,
	PartyKey,
	PersonId,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	PluginName,
	Problem,
	queries,
	type RefState,
	type Schema,
	type Self,
	SessionId,
	SourceKey,
	type Static,
	str,
	type TableItem,
	ThingId,
	ThingOrWorkspaceId,
	union,
	unknown,
	until,
	ViewId,
	type Watchable,
	WorkspaceId,
	WorkspacePath,
} from "@earendil-works/pi-roam/v1";
import type { KeptDeclaration } from "@earendil-works/pi-roam/v1/server";
import type { ArchivedSource } from "./archived-lists.ts";
import { BlockSchema } from "./block.ts";
import type { Asker } from "./callers.ts";
import {
	ATTENTION,
	Caller,
	CleanupSource,
	callerKeyOf,
	Item,
	KeptClaim,
	KeptFile,
	KeptFrom,
	KeptRemoval,
	ManagedBy,
	NamedSource,
	type NEW_AGENTS,
	OpensWith,
	Party,
	Source,
} from "./contract.ts";
import type { RegisteredHooks } from "./hooks.ts";
import type { InterfaceIdentity } from "./interface.ts";
import type { KindInfo } from "./kind.ts";
import type { KindFacts } from "./kind-facts.ts";
import type { LineInfo } from "./line-infos.ts";
import type { ComputedSource, KeyedSource } from "./list-rows.ts";
import type { ArchivedRow, RolePlaceRow } from "./lists.ts";
import { InviteUses } from "./lists.ts";
import { Makes } from "./makes.ts";
import type { Mark } from "./marks.ts";
import { MovedUses, MoveReport } from "./moves.ts";
import { PersonGroup } from "./person.ts";
import { thingsPlugin } from "./plugin.ts";
import { CurrentSchema, JudgedRowSchema, type LockedKeep, type PolicyNow } from "./policy.ts";
import { PolicyReport } from "./policy-report.ts";
import { FieldStateSchema, JsonValueSchema, PolicyValues } from "./policy-values-report.ts";
import type { PathAsker } from "./presence-paths.ts";
import type { MovePulseSource } from "./pulses.ts";
import {
	RaisedRequest,
	RequestHead,
	RequestId,
	RequestInboxFields,
	RequestOutcome,
	RequestPageFields,
	RequestReadAt,
	RequestValue,
	RequestWhy,
	ServerRequestFields,
	type SessionRequestDelivery,
	type SessionRequestDeliveryResult,
	SessionRequestPage,
	SessionRequestPageArgs,
	SessionRequestRaise,
	SessionRequestReceipt,
	SessionRequestRow,
	StoredRequestPage,
	StoredRequestView,
} from "./request-contract.ts";
import type { RolePlacesSource } from "./role-places.ts";
import { Role, Rung } from "./rungs.ts";
import type { Selection } from "./selection-spec.ts";
import { RunsStored } from "./tables.ts";
import type { TargetThing, TargetWorkspace } from "./target-names.ts";
import type { TargetThingsSource, TargetWorkspacesSource } from "./target-names-view.ts";
import type { WorkspaceActivity, WorkspaceKindInfo } from "./workspace.ts";
import type { Attachment, ChildrenSource, GroupAttachment, ViewSource } from "./world.ts";
import type { Ref } from "./world-view.ts";
import type { ViewHold } from "./world-views.ts";

/** A plugin's roster scope. Its subjects have identities in `provider`, independent of `scope`. */
export const PluginRosterScope = obj({ plugin: PluginName, provider: str({ min: 1 }), scope: str({ min: 1 }) });

/** A plugin's roster scope (see `PluginRosterScope`). */
export type PluginRosterScope = Static<typeof PluginRosterScope>;

/** A connected source may sync a roster. A verified source has finished syncing it and can be offered for new roles. */
export type PluginGroupSource = { readonly kind: "connected" | "verified"; readonly source: PluginRosterScope };

/** Connected roster scopes by their group-manager keys. `null` withdraws a contribution. */
export const PluginGroupSources = thingsPlugin.registry<
	PluginGroupSource | null,
	ReadonlyMap<string, TableItem<PluginGroupSource>>
>("plugin-group-sources", { version: 1 });

/**
 * Where others reach this Pi, as a plugin names it. `relay`: through a plugin that relays it, `base` where a copied
 * address of a page starts, the page's path after it (the relay's page of the Pi, as a framing host's link base, or the
 * Pi's origin there; no trailing `/`), `joinUrl` where its invite links start (`<joinUrl>/<invite>.<secret>`, no
 * trailing `/`). `host`: a host name the Pi answers on itself, `origin` its address there (`https://<host>`), where the
 * base's own addresses are (the invite page) and a copied address starts.
 */
export type PublicAddress =
	| { readonly kind: "relay"; readonly base: string; readonly joinUrl: string }
	| { readonly kind: "host"; readonly origin: string };

/**
 * This Pi's public addresses (target §10), best first: a relay's, then a host name's; one of each kind (`null`
 * withdraws a contribution; a second of a kind is reported, the first kept), empty with none. The invite links and the
 * page's copied addresses take the first.
 */
export const PublicAddresses = thingsPlugin.registry<PublicAddress | null, readonly PublicAddress[]>(
	"public-addresses",
	{ version: 1 },
);

/**
 * What a relay says of a Pi id: `notClaimed`, no relay knows the id (or the route asked with it is no page's); else
 * the answering relay (`relay`, the answering plugin's declared name: a plugin naming another relay is its own
 * responsibility, plugins being the owner's code): `pi`, a Pi this Pi's sign-in at the relay lists, named in the
 * relay's own terms (`pi`, each field a text the relay defines); `signedOut`, this Pi isn't signed in to the relay (or
 * must sign in again); `unreachable`, the relay could not be asked.
 */
export type PiLookUp =
	| { readonly kind: "notClaimed" }
	| { readonly kind: "pi"; readonly relay: PluginName; readonly pi: { readonly [field: string]: string } }
	| { readonly kind: "signedOut" | "unreachable"; readonly relay: PluginName };

/**
 * A relay plugin's side of the Pis reached through its relay. `lookUp`: what the relay says of Pi id `pi`,
 * `undefined` when it doesn't know the id (another relay may). Opening a Pi and listing the relay's Pis join this
 * object later.
 */
export type PiRelay = {
	lookUp(pi: string, context: Context): Promise<Exclude<PiLookUp, { readonly kind: "notClaimed" }> | undefined>;
};

/**
 * The relays Pis are reached through: each relay plugin's `PiRelay`, composed as Chord's `Authenticators` into one
 * whose `lookUp` asks them in plugin order until one answers (a relay that throws reported and skipped, none started
 * once the context is aborted), and answers `notClaimed` when none does or the route the Pi is opened at is no page's
 * (a dot segment, or under the base's prefixes `/_pi-roam/` and `/_p4/`, its first segment decoded; then no relay is
 * asked). Contributors: the relay plugins; consumer: the host bridge's command `pi-look-up`, which the desktop apps ask
 * which Pi a deep link opens.
 */
export const PiRelays = thingsPlugin.registry<
	PiRelay,
	{ lookUp(pi: string, route: string, context: Context): Promise<PiLookUp> }
>("pi-relays", { version: 1 });

/** A verified group snapshot. Memberships name the subjects enrolled in the same scope. */
export const PluginGroupSnapshot = obj({
	source: PluginRosterScope,
	groups: arr(obj({ subject: str({ min: 1 }), name: str({ min: 1, max: 200 }), members: arr(str({ min: 1 })) })),
});

/** A verified roster from one scope of a plugin. Subjects are stable across that plugin's scopes. */
export const PluginPeopleSnapshot = obj({
	source: PluginRosterScope,
	exclude: opt(str()),
	members: arr(obj({ subject: str({ min: 1 }), name: str({ min: 1, max: 200 }), person: opt(PersonId) })),
});

/**
 * Why a redemption was refused, as the link's page words it: no such link, a wrong secret, used up or revoked
 * (`invalid`: a spent link leaves no row); `expired`; its workspace or thing removed or archived (`gone`); its maker no
 * longer holds Share there, or may no longer bring people into its group (`inviter`); its group gone (`groupGone`).
 */
export const RefusalReason = oneOf("invalid", "expired", "gone", "inviter", "groupGone");

/** Why a redemption was refused (see `RefusalReason`). */
export type RefusalReason = Static<typeof RefusalReason>;

/**
 * What redeeming an invite link did (`InviteWrites.redeem`): refused, with its reason (nothing written); a newcomer
 * asked for their name first (`asks`: the link checked as a redemption would be, nothing written; `note` the
 * inviter's for a one-use link, else `""`); a person signed in already given the link's role (`joined`); a new person made with the
 * name they gave and given its role, or the one a one-use link made before whose sign-in is not issued yet (`made`;
 * `several`: the link is for more than one use, so there is nothing to spend). Both say where it opens: the link's
 * workspace (`thing` `""`), or its thing at the workspace it lives in, with the ids from Pi down to it (`path`).
 */
export const Redeemed = union([
	obj({ kind: lit("refused"), reason: RefusalReason }),
	obj({ kind: lit("asks"), note: str() }),
	obj({ kind: lit("joined"), workspace: WorkspaceId, thing: ThingId, path: arr(WorkspaceId) }),
	obj({
		kind: lit("made"),
		person: PersonId,
		name: str(),
		workspace: WorkspaceId,
		thing: ThingId,
		path: arr(WorkspaceId),
		several: bool(),
	}),
]);

/** A write made through a workspace's object, checked there at its turn: the workspace and its caller. */
export const CheckedFrom = obj({ workspace: WorkspaceId, caller: Caller });

/** What redeeming an invite link did (see `Redeemed`). */
export type Redeemed = Static<typeof Redeemed>;

/** Whether spending a one-use link was this completion's (`spent`), or not (`lost`: its sign-in must not stand). */
export const Spent = union([obj({ kind: lit("spent") }), obj({ kind: lit("lost") })]);

/** Whether spending a one-use link was this completion's (see `Spent`). */
export type Spent = Static<typeof Spent>;

/**
 * A thing: its id, kind, name, own default view (`""`: none), maker, and who keeps it from which config file (`null`:
 * nobody).
 */
export const ThingRow = obj({
	thing: ThingId,
	kind: KindName,
	name: str(),
	view: str<ViewId>(),
	madeBy: Source,
	madeAt: num<EpochMs>(),
	kept: union([KeptFrom, nul()]),
});

/** A thing kept from a config file, as a keeper's sweep reads it: its id, kind and who keeps it from where. */
export const KeptRow = obj({ thing: ThingId, kind: KindName, kept: KeptFrom });

/** A thing kept from a config file (see `KeptRow`). */
export type KeptRow = Static<typeof KeptRow>;

/** A keeper's things from one file (`kept.ofKeeper`): by keeper and file. */
const KEPT_QUERIES = { ofKeeper: obj({ keeper: PluginName, file: KeptFile }) };

/**
 * A workspace: its id, its workspace kind, name and what it opens with (a view, an app or `null`), the workspace
 * above (`""`: none), whether it is Private, whether things from above show by default, and its path from the root
 * (itself last), also as text (`pathText`: each id followed by `/`), for prefix reads of a subtree.
 */
export const WorkspaceRow = obj({
	workspace: WorkspaceId,
	kind: KindName,
	name: str(),
	opensWith: OpensWith,
	parent: WorkspaceId,
	private: bool(),
	showsThings: bool(),
	path: arr(WorkspaceId),
	pathText: WorkspacePath,
	/** 0 while live, else the value of the archive that took it (target §8, `archive.ts`). */
	archivedAt: EpochMs,
});

/** A workspace (see `WorkspaceRow`). */
export type WorkspaceRow = Static<typeof WorkspaceRow>;

/** A thing's place: the workspace it lives in, with its kind, and its name (a fact that decides no access). */
export const PlaceRow = obj({ workspace: WorkspaceId, thing: ThingId, kind: KindName, name: str() });

/**
 * A role row (target §11): `party`'s role at `at` (a workspace, or a thing), its plugin roles, what wrote it and who
 * set it.
 */
export const RoleRow = obj({
	at: ThingOrWorkspaceId,
	party: Party,
	role: Role,
	extras: arr(str()),
	source: Source,
	by: Source,
});

/** A role row (see `RoleRow`). */
export type RoleRow = Static<typeof RoleRow>;

/**
 * An elevation (target §11, "Elevations"): `party`'s Admin at workspace `at`, given by `by` at `grantedAt`, until
 * `until` (`NO_TIME`: until taken back), through request `request` (`""`: none).
 */
export const ElevationRow = obj({
	at: WorkspaceId,
	party: Party,
	by: Source,
	grantedAt: EpochMs,
	until: EpochMs,
	request: RequestId,
});

/** An elevation (see `ElevationRow`). */
export type ElevationRow = Static<typeof ElevationRow>;

/** A thing from above, shown or hidden in a workspace by hand. */
export const SwitchRow = obj({ workspace: WorkspaceId, item: Item, shown: bool() });

/** A person: their id, name, whether they have the owner flag, and who made them. */
export const PersonRow = obj({ person: PersonId, name: str(), owner: bool(), madeBy: Source });

/** A person's id and name: what other plugins read (`People`). */
export const PersonName = obj({ person: PersonId, name: str() });

/** A person's id and name (see `PersonName`). */
export type PersonName = Static<typeof PersonName>;

/** A group: its id, name, and who changes its members. */
export const GroupRow = obj({ group: GroupId, name: str(), managedBy: ManagedBy });

/** A member of a group with their name, as one source put them there (`Group.members`' row). */
export const GroupMemberNamed = obj({ person: PersonId, name: str(), source: Source, removable: bool() });

/** A person in a group, as one source put them there. */
export const GroupMemberRow = obj({ group: GroupId, person: PersonId, source: Source });

/**
 * What a caller gets for one thing they are let in on: its kind, its ticks (sorted), the version of the kind's contract
 * they were read at, how far above it is linked, its name, the interface its kind implements (`""`: none; a workspace's
 * own: none, its kind is `pi.things.workspace`'s contract, target §7, §8); on a workspace's own thing
 * also the workspaces above it the caller is present in (item 96) and what they may make there (`makes`, target §8). An
 * archived workspace gives nobody anything: it is no workspace of the World's until restored.
 */
export const Answer = obj({
	kind: KindName,
	version: int(),
	ticks: arr(str()),
	depth: int(),
	name: str(),
	implements: KindName,
	above: opt(arr(WorkspaceId)),
	makes: opt(Makes),
});

/** The fields of a make (`MakeArgs`; the store's make adds its caller): a thing's, or a workspace's. */
const MAKE_FIELDS = {
	kind: KindName,
	workspace: WorkspaceId,
	name: str({ min: 1, max: 200 }),
	input: unknown(),
	by: Source,
};

/** What a make hands over (target §8, server code): see `ThingsStore.make`. */
export const MakeArgs = obj(MAKE_FIELDS);

/**
 * A server make's options: its key, fixed, a keeper's claim, and a kind's input as prepared elsewhere (`prepared`: JSON
 * by the kind's own `prepared` schema, checked in the make; Chord has no JSON-value schema, so `unknown()` read as JSON).
 */
const SERVER_MAKE_OPTIONS = {
	key: opt(str({ min: 1, max: 200 })),
	fixed: opt(lit(true)),
	kept: opt(KeptClaim),
	prepared: opt(unknown() as Schema<JsonValue>),
};

/** A committed make whose `made` has not succeeded yet: its thing, how often its hooks failed, the last error. */
export const MadePending = obj({ thing: ThingOrWorkspaceId, attempts: int(), error: opt(str()) });

/** The install's default app, its one row (`DefaultApp`). */
export const HomeRow = obj({ app: str<ViewId>() });

/**
 * A record a plugin binds to a thing (`ThingRecords`): the plugin owning it, its token (unique across owners) and the
 * ordinary thing whose life it follows.
 */
export const ThingRecordRow = obj({ owner: PluginName, token: str(), thing: ThingId });

/** A record bound to a thing (see `ThingRecordRow`). */
export type ThingRecordRow = Static<typeof ThingRecordRow>;

/** A record's write reserved, its token taken already, or its thing changed (gone, or its make settled otherwise). */
export const RecordReserveResult = union([
	obj({ kind: lit("reserved") }),
	obj({ kind: lit("collision") }),
	obj({ kind: lit("changed") }),
]);

/** A record committed, or its reservation or its thing changed. */
export const RecordCommitResult = union([obj({ kind: lit("committed") }), obj({ kind: lit("changed") })]);

/** The committed records: one of an owner on a thing, and an owner's on a thing, by token. */
const RECORD_QUERIES = {
	one: obj({ owner: PluginName, token: str(), thing: ThingId }),
	ofThing: obj({ owner: PluginName, thing: ThingId }),
};

/** Whether one workspace is archived now (`Things.archivedOf`'s answer, per workspace). */
export const ArchivedOf = obj({ workspace: WorkspaceId, archived: bool() });

/** Whether one workspace is archived now (see `ArchivedOf`). */
export type ArchivedOf = Static<typeof ArchivedOf>;

/** A row's facts as its kind's plugin sets them (see `Things.setFacts`); a field left out stays as it is. */
export const RowFactsArgs = obj({
	row: ThingOrWorkspaceId,
	kind: KindName,
	touchedAt: opt(EpochMs),
	attention: opt(oneOf(...ATTENTION)),
	summary: opt(unknown()),
});

/**
 * A row's facts as the World holds them (`Things.factsOf`): when it was last active, what it asks of its viewers, its
 * summary in its kind's shape in use (`null`: none).
 */
export const WorldFacts = obj({
	row: ThingOrWorkspaceId,
	touchedAt: EpochMs,
	attention: oneOf(...ATTENTION),
	summary: unknown(),
});

/** A row's facts as the World holds them (see `WorldFacts`). */
export type WorldFacts = Static<typeof WorldFacts>;

/**
 * The writes of what a thing runs after its make, and its row as the judgements read it (target §4, "Policy";
 * `runs-facts.ts`): the owner of a kind whose things run something marks a thing, writes, and settles the mark.
 */
const RUNS_MEMBERS = {
	/**
	 * Marks `thing` changing with a new token, replacing any unresolved mark at once (the row stays closed for everyone
	 * until a settle of this token); refused when it has no live row of a kind whose things run something.
	 */
	markRuns: method(obj({ thing: ThingId }), obj({ token: str() })),
	/**
	 * Settles `thing`'s mark `token` with its store's committed value: set with what it runs; `unknown` leaves it
	 * changing. Dropped when the row's mark isn't `token` (a newer mark, the row gone or made again).
	 */
	settleRuns: method(obj({ thing: ThingId, token: str(), current: CurrentSchema })),
	/** Thing `thing`'s live row as the judgements read it now (`null`: none). */
	judgedRow: method(obj({ thing: ThingId }), union([nul(), JudgedRowSchema])),
};

/**
 * What the seeded kinds' pushers (`policy-push.ts`) read and write in the store (target §4, "Policy"): the lock
 * requests and the seeded things they wake on, the records of what was pushed (`policy-records.ts`), and a lock's
 * binding and settling (`policy-locks.ts`), each fenced by its request's serial. Things-layer code only.
 */
const PUSH_MEMBERS = {
	/** Each locked kind's request now: its serial (a bind's and a settle's fence). */
	lockRequests: map(obj({ serial: int() })),
	/** Each seeded kind's seeded thing, once made (what a pusher and a conversion wait on). */
	seeds: map(ThingId),
	/**
	 * A step of kind `kind`'s pusher at `generation` begins, under claim `claim` (its caller's own name for it), once the
	 * kind's step running now ended: the answers kept from earlier steps written first, then the kind's records by field
	 * (the file value last pushed to each, a removed field's older record absent); `null` when `generation` isn't the
	 * installed one (a newer step follows). The caller ends the claim (`endPushStep`) whatever came of this call.
	 */
	pushStep: method(
		obj({ kind: KindName, generation: int(), claim: str() }),
		union([nul(), obj({ records: map(unknown()) })]),
	),
	/** Claim `claim` on kind `kind` ended: the kind's next step may begin (one never taken, or ended already: nothing). */
	endPushStep: method(obj({ kind: KindName, claim: str() })),
	/** Clears kind `kind`'s records of `fields` (before their push). */
	clearPushed: method(obj({ kind: KindName, fields: arr(str()) })),
	/**
	 * Records `values` (by field) pushed to kind `kind` by a step of `generation`: all kept at once, then each written (a
	 * failed write is written at the next step); a field removed after the step dropped, its siblings kept.
	 */
	setPushed: method(obj({ kind: KindName, values: map(unknown()), generation: int() })),
	/**
	 * Binds kind `kind`'s lock request `serial` to its seed and the converted values of its locked fields, gating it again
	 * first when it was released or held closed.
	 */
	bindLock: method(obj({ kind: KindName, serial: int(), seed: ThingId, values: map(unknown()) })),
	/**
	 * Settles kind `kind`'s lock request `serial` by what the pusher read of each locked field, or failed and why;
	 * answers whether it was taken (a read made while the request wasn't being applied is not).
	 */
	settleLock: method(
		obj({
			kind: KindName,
			serial: int(),
			outcome: union([
				obj({ kind: lit("read"), read: map(unknown()) }),
				obj({ kind: lit("failed"), why: MessageSchema }),
			]),
		}),
		bool(),
	),
	/** Fails kind `kind`'s lock request `serial` for `why` at its deadline, while its attempt begun `since` is applying. */
	expireLock: method(obj({ kind: KindName, serial: int(), since: int(), why: MessageSchema })),
	/**
	 * Kind `kind`'s pusher's last step at `generation`: each field's state and its store's value now, why its lock isn't
	 * in force yet (the report of `pi.json`'s values, `PolicyValuesView`); an older generation's is dropped.
	 */
	reportPush: method(
		obj({
			kind: KindName,
			generation: int(),
			fields: map(obj({ state: FieldStateSchema, effective: opt(JsonValueSchema) })),
			why: MessageSchema,
		}),
	),
	/** The values and locks of the config files' `kinds` entries, as owners read them; `null` before the first install. */
	policyValues: union([nul(), PolicyValues]),
};

/** A restore's id (`Things.beginRestore`): what ends it, so a late end of one never ends the next. */
export type RestoreId = Brand<string, "pi.things.restore">;
export const RestoreId = str<RestoreId>();

/** The things layer's store: every table's rows as named queries (each a key or index search), and every write. */
export const ThingsStore = thingsPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		...RUNS_MEMBERS,
		...PUSH_MEMBERS,
		things: queries(ThingRow, {
			one: obj({ thing: ThingId }),
			ofIds: obj({ things: arr(ThingId) }),
			ofMaker: obj({ sourceKey: SourceKey, kind: KindName }),
		}),
		/** The things kept from config files (see `Things.kept`). */
		kept: queries(KeptRow, KEPT_QUERIES),
		/** Who keeps `thing` from which file (see `Things.keptOf`). */
		keptOf: method(obj({ thing: ThingId }), union([KeptFrom, nul()])),
		/** Whether a restore is under way now (see `Things.restoring`). */
		restoring: bool(),
		workspaces: queries(WorkspaceRow, {
			one: obj({ workspace: WorkspaceId }),
			ofIds: obj({ workspaces: arr(WorkspaceId) }),
			children: obj({ parent: WorkspaceId }),
			ofKind: obj({ kind: KindName }),
		}),
		places: queries(PlaceRow, { one: obj({ thing: ThingId }), here: obj({ workspace: WorkspaceId }) }),
		records: queries(ThingRecordRow, RECORD_QUERIES),
		roles: queries(RoleRow, { at: obj({ at: ThingOrWorkspaceId }), ofParty: obj({ partyKey: PartyKey }) }),
		/** The elevations at a place (live and archived), and a party's. */
		elevations: queries(ElevationRow, { at: obj({ at: WorkspaceId }), ofParty: obj({ partyKey: PartyKey }) }),
		switches: queries(SwitchRow, { here: obj({ workspace: WorkspaceId }) }),
		// `all`: every person in key order (the owner's picker).
		persons: queries(PersonRow, { one: obj({ person: PersonId }), owners: obj({}), all: obj({}) }),
		/** Persons' names: what `People` re-exposes (a facade lists the same item schema, ERNDL-1290). */
		personNames: queries(PersonName, { ofIds: obj({ persons: arr(PersonId) }) }),
		// `all`: every group in key order (the owner's picker, things-decisions 178).
		groups: queries(GroupRow, { one: obj({ group: GroupId }), ofIds: obj({ groups: arr(GroupId) }), all: obj({}) }),
		/** A group's members with their names, one row per source (`Group.members`). */
		groupMembersNamed: queries(GroupMemberNamed, { ofGroup: obj({ group: GroupId }) }),
		/** A person's groups with their names and managers, one row per source (`Person.groups`). */
		personGroups: queries(PersonGroup, { ofPerson: obj({ person: PersonId }) }),
		/** The install's default app: its row, none while no owner set one. */
		home: queries(HomeRow, { one: obj({}) }),
		groupMembers: queries(GroupMemberRow, {
			ofPerson: obj({ person: PersonId }),
			one: obj({ group: GroupId, person: PersonId }),
		}),
		/**
		 * Makes a thing of thing kind `kind` living in `workspace`, as `makeThing` asks (target §4, §8): `input` checked
		 * against the registered kind's input, a new id, the pending make, its `making` (a throw makes nothing), then one
		 * commit: the thing (with its interface), its place, and a person maker's row (`(T, maker, Admin)`); then `made`,
		 * retried until it succeeds. A commit refused after `making` runs its `deleted`. With `caller`
		 * (`Workspace.makeThing`'s, not the server), only a kind the caller's `makes` offers in `workspace` at the commit
		 * (`mayNotMake`), the caller's own rung read there. With `key` (server code only, no `caller`), its id derives
		 * from the key (`keyed-make.ts`): a live thing of that id is answered and nothing made. With `fixed: true`, only
		 * server code, in Pi and without a key: a fresh thing fixed from its first commit. With `kept` (server code only,
		 * in Pi, with a key, not fixed): a thing kept from a config file (see `Things.make`). Answers its id.
		 */
		make: method(obj({ ...MAKE_FIELDS, ...SERVER_MAKE_OPTIONS, caller: opt(Caller) }), ThingId),
		/**
		 * Makes a workspace of workspace kind `kind` right below `workspace` (see `make`): its `making`, then one commit:
		 * its line, a person maker's row (`(W, maker, Admin)`), its own agents' row for a kind with a session's agents,
		 * Private when `making` says so, and the things its `making` names, checked against its requirements; then its
		 * `made`, retried until it succeeds. With `caller` (`Workspace.makeWorkspace`'s), only a kind its `makes` offers
		 * there. Answers its id.
		 */
		makeWorkspace: method(obj({ ...MAKE_FIELDS, caller: opt(Caller) }), WorkspaceId),
		/**
		 * Removes thing `thing`, living in `workspace`: removing is deleting (target §8; its kind's `deleted` runs after the
		 * commit); a fixed one is refused (`fixedStays`). With `caller` (`Workspace.removeThing`'s, not the server), Move
		 * in `workspace` checked in the same operation as the write, and a kept one refused (`keptStays`). With `kept`
		 * (server code only), a kept removal (see `Things.remove`).
		 */
		remove: method(obj({ workspace: WorkspaceId, thing: ThingId, caller: opt(Caller), kept: opt(KeptRemoval) })),
		/**
		 * Moves thing `thing` from workspace `from`, where it lives, into `workspace` in one commit (target §8): its place
		 * and nothing else changes (its rows and switches stay with it). With `caller` (`Workspace.moveThing`'s, not the
		 * server), checked in the same operation as the write: Move at both ends, Share's check on the thing at `from`
		 * (a move changes who gets it), and, when `from` is above `workspace`, the thing not hidden on its way down; not
		 * fixed and not kept, whoever moves it; one of an `override` kind per workspace (`mayNotMove`, `fixedStays`,
		 * `keptStays`, `oneHere`).
		 */
		move: method(obj({ workspace: WorkspaceId, from: WorkspaceId, thing: ThingId, caller: opt(Caller) })),
		/**
		 * Archives workspace `workspace`, a live one right below `parent`, with everything live below it (`archived`), or
		 * restores `workspace`, archived below `parent`, the nearest live workspace above it: what its archive took, and
		 * each archived workspace between with what is at it (target §8, `archive.ts`). One commit either way; an
		 * archived one archived again, or a live one restored, changes nothing. With `caller`
		 * (`Workspace.archiveWorkspace`'s, not the server), Move in `parent` checked in the same operation as the write.
		 * Answers whether it is archived after.
		 */
		setArchived: method(
			obj({ parent: WorkspaceId, workspace: WorkspaceId, archived: bool(), caller: opt(Caller) }),
			obj({ archived: bool() }),
		),
		/**
		 * Moves workspace `workspace`, a live one right below `parent`, with everything below it (archived lines
		 * included) to right below `to`, in one commit (target §8, `TreeWrites.moveWorkspace`): its line's parent and
		 * every path text at and below it rewritten; the uses of groups managed by a workspace it leaves (above it and
		 * not above `to`) at and below it removed (role rows, memberships, invites). Checked at the commit: `to` live,
		 * holding workspaces, not it nor below it; with `caller` (`Workspace.moveWorkspace`'s, not the server) Move in
		 * `parent` and in `to`. Answers how many group uses it removed.
		 */
		moveWorkspace: method(
			obj({ parent: WorkspaceId, workspace: WorkspaceId, to: WorkspaceId, caller: opt(Caller) }),
			MovedUses,
		),
		/**
		 * What moving `workspace` to right below `to` would take from it (`moves.ts`'s `MoveReport`), read at the store's
		 * turn under the move's own check (refused exactly as the move would be), with every `ThingReferences`
		 * contribution's counts; nothing written. A move to where it is already reports nothing.
		 */
		moveReport: method(
			obj({ parent: WorkspaceId, workspace: WorkspaceId, to: WorkspaceId, caller: opt(Caller) }),
			MoveReport,
		),
		/** Whether each of `workspaces` is archived now (see `Things.archivedOf`). */
		archivedOf: method(obj({ workspaces: arr(WorkspaceId) }), arr(ArchivedOf)),
		/** Whether a workspace of workspace kind `kind` exists, not removed (see `Things.hasWorkspaceOfKind`). */
		hasWorkspaceOfKind: method(obj({ kind: KindName }), bool()),
		/** Begins a restore by thing kind `kind`, on the store's line (see `Things.beginRestore`); answers its id. */
		beginRestore: method(obj({ kind: KindName }), obj({ restore: RestoreId })),
		/** Ends restore `restore` (see `Things.endRestore`). */
		endRestore: method(obj({ restore: RestoreId })),
		/** Marks restore `restore` stuck with why (see `Things.markRestoreStuck`). */
		markRestoreStuck: method(obj({ restore: RestoreId, problem: Problem })),
		/** Why the restore under way is stuck; `null` while none is (see `Things.stuckRestore`). */
		stuckRestore: union([Problem, nul()]),
		/** The installed policy's report (`PolicyReportView`); `null` until the store installed one. */
		policyReport: union([nul(), PolicyReport]),
		/**
		 * The committed makes whose `made` has not succeeded yet (target §4): per thing, how often its hooks failed and
		 * the last error.
		 */
		madePending: arr(MadePending),
		/**
		 * Renames a thing. With `from` (`Workspace.renameThing`'s), checked at the write's turn: Rename there for its
		 * caller, then the thing living there.
		 */
		rename: method(obj({ thing: ThingId, name: str({ min: 1, max: 200 }), from: opt(CheckedFrom) })),
		/** Sets the view a thing opens with (`""`: its kind's first); with `from`, checked as `rename` is. */
		setView: method(obj({ thing: ThingId, view: str<ViewId>({ max: 200 }), from: opt(CheckedFrom) })),
		/**
		 * Renames live workspace `workspace` (`Workspace.rename`: Rename there, with `caller`), checked at the write's
		 * turn over the live lines: an archived one is refused as for none (archived is unreadable until restored).
		 */
		renameWorkspace: method(obj({ workspace: WorkspaceId, name: str({ min: 1, max: 200 }), caller: opt(Caller) })),
		/** Sets what live workspace `workspace` opens with, a view or an app (`null`: none; `Workspace.setOpensWith`). */
		setOpensWith: method(obj({ workspace: WorkspaceId, opensWith: OpensWith, caller: opt(Caller) })),
		/**
		 * Removes workspace `workspace` and everything below it: its line goes in one commit (the subtree gives nothing
		 * from then on), the rest in background commits, one workspace each; each workspace's kinds are told
		 * (`workspaceGone`). Pi stays. With `parent` (`Workspace.removeWorkspace`'s), refused unless its line, live or
		 * archived, still names `parent` at the write's turn (a move between the caller's look and the write), and with
		 * `caller` unless Move there is theirs (checked first); without, server code removes it by id.
		 */
		removeWorkspace: method(obj({ workspace: WorkspaceId, parent: opt(WorkspaceId), caller: opt(Caller) })),
		/**
		 * Shows or hides a thing from above in live workspace `workspace` (target §8); `shown` left out removes the switch
		 * (the default decides). Checked at the write's turn: Hide there for `caller`, then the thing coming down from
		 * above (`fromAboveOnly`, for any other). One of an `override` kind hidden hides every one of its kind from above
		 * there but one shown there by its own switch (target §8).
		 */
		setSwitch: method(obj({ workspace: WorkspaceId, item: Item, shown: opt(bool()), caller: opt(Caller) })),
		/** Sets whether things from above show in live `workspace` by default; Hide there for `caller`. */
		setDefaults: method(obj({ workspace: WorkspaceId, showsThings: bool(), caller: opt(Caller) })),
		/** Makes `workspace` Private or not: rows from above stop there, but Admin's (target §11). */
		setPrivate: method(obj({ workspace: WorkspaceId, private: bool(), caller: opt(Caller) })),
		/** Sets the install's default app (`DefaultApp.setApp`: an owner's, the id's characters checked there). */
		setDefaultApp: method(obj({ app: str<ViewId>() })),
		/** Sets the install's default app to `app` only while none is set (see `Things.offerDefaultApp`). */
		offerDefaultApp: method(obj({ app: str<ViewId>() })),
		/**
		 * Sets `party`'s role row at `workspace`, or on `thing` (living or coming down there): `role` a rung or `none`,
		 * `extras` plugin roles; written by `source` (`manual` by hand, the system, an invite) and set by `by` (Share's
		 * "Why?"). One row per party and place or thing, replaced: server code's. A row for a session's agents outside
		 * their session makes that session Private in the same commit (target §11, "A setup agent"). With `caller`,
		 * checked at the write's turn: Share there (Admin, and Admin on the thing for a thing's row), a party the pickers
		 * offer, a workspace-managed group only in its subtree, never the owner's row at Pi.
		 */
		setRole: method(
			obj({
				workspace: WorkspaceId,
				thing: opt(ThingId),
				party: Party,
				role: Role,
				extras: opt(arr(str({ max: 200 }))),
				source: Source,
				by: Source,
				caller: opt(Caller),
			}),
		),
		/**
		 * Sets `party`'s rung at `workspace`, or on `thing` there, keeping the rest of its row (`RoleWrites.held`; no plugin
		 * role with `none`): `Workspace.setRole`, checked as `setRole`.
		 */
		setRung: method(
			obj({
				workspace: WorkspaceId,
				thing: opt(ThingId),
				party: Party,
				role: Role,
				source: Source,
				by: Source,
				caller: opt(Caller),
			}),
		),
		/**
		 * Adds plugin role `extra` to `party`'s row at `workspace`, or on `thing` there (`on`), or takes it off, keeping the
		 * rest (`RoleWrites.held`): a party with no row of its own there gets one with its role there
		 * (`Workspace.setRoleExtra`, checked as `setRole`), and none is written for a role already as asked; refused for a
		 * party with no role there, and for an `extra`, on or off, neither offered there nor held by its row there.
		 */
		setRoleExtra: method(
			obj({
				workspace: WorkspaceId,
				thing: opt(ThingId),
				party: Party,
				extra: str({ max: 200 }),
				on: bool(),
				source: Source,
				by: Source,
				caller: opt(Caller),
			}),
		),
		/** Removes `party`'s role row at `workspace`, or on `thing` there (`Workspace.unsetRole`, checked as `setRole`). */
		unsetRole: method(obj({ workspace: WorkspaceId, thing: opt(ThingId), party: Party, caller: opt(Caller) })),
		/**
		 * Elevates `party` to Admin at live `workspace` (target §11, "Elevations"), on top of its role row there, until
		 * `until` (`NO_TIME`: until taken back), given by `by` through `request` (none: `""`); replaces the party's one
		 * there. One for a session's agents outside their session makes that session Private in the same commit. Server
		 * code's (a request's approval writes it in its own commit): a workspace-managed group only in its subtree.
		 */
		elevate: method(
			obj({ workspace: WorkspaceId, party: Party, until: EpochMs, by: Source, request: opt(RequestId) }),
		),
		/**
		 * Takes back `party`'s elevation at `workspace`: only it goes, the role row there stays as it is; none there takes
		 * nothing. With `caller`, checked at the write's turn: Share there (which the elevated agents hold there by it, so
		 * their own Take back passes).
		 */
		takeBack: method(obj({ workspace: WorkspaceId, party: Party, caller: opt(Caller) })),
		/** Makes a person (no owner flag), made by `madeBy` (the cleanup of that source takes them). */
		createPerson: method(obj({ name: str({ min: 1, max: 200 }), madeBy: Source }), PersonId),
		/** Renames a person (`Person.renamePerson`, their own; target §10); refused for none. */
		renamePerson: method(obj({ person: PersonId, name: str({ min: 1, max: 200 }) })),
		syncPluginPeople: method(PluginPeopleSnapshot, arr(obj({ subject: str(), person: PersonId }))),
		syncPluginGroups: method(PluginGroupSnapshot),
		/**
		 * Removes person `person` from the Pi (`Person.removePerson`, an owner's; target §10), in one commit: their role
		 * rows, group memberships, marks and the invite links they made go with their row, and their sign-ins end after
		 * it; the rows they set for others and what they made stay. With `caller`, an owner removing someone not an owner,
		 * checked at the write's turn.
		 */
		removePerson: method(obj({ person: PersonId, caller: opt(Caller) })),
		/** Revokes a roster-created non-owner's direct grants in one commit, checked as an owner at the write's turn. */
		revokeDirectAccess: method(obj({ person: PersonId, caller: Caller })),
		/**
		 * Gives person `person` the owner flag (`owner: true`) or takes it (`AllPeople.setOwner`, an owner's; target §10,
		 * §11), in one commit with their row at Pi: on, `(Pi, person, Admin)` written by the system as the owner,
		 * replacing any row of theirs there; off, that row removed (their other rows stay). One already so writes nothing.
		 * Taking it from the machine's owner is refused (`machineOwnerStays`). With `caller`, an owner, checked at the
		 * write's turn.
		 */
		setOwner: method(obj({ person: PersonId, owner: bool(), caller: opt(Caller) })),
		/** Makes a global group managed by `managedBy`. */
		makeGroup: method(obj({ name: str({ min: 1, max: 200 }), managedBy: ManagedBy }), GroupId),
		/**
		 * Makes a group workspace `workspace` manages (no role row: Share gives it one); answers its id. With `caller`
		 * (`Workspace.makeGroup`), Share there checked at the write's turn.
		 */
		makeWorkspaceGroup: method(
			obj({ workspace: WorkspaceId, name: str({ min: 1, max: 200 }), caller: opt(Caller) }),
			GroupId,
		),
		/**
		 * Puts a person into a group as `source` did (a second source: a second row); with `caller` (`Group.addMember`):
		 * the group's manager, to whom the picker offers the person, checked at the write's turn.
		 */
		addToGroup: method(obj({ group: GroupId, person: PersonId, source: Source, caller: opt(Caller) })),
		/**
		 * Replaces the groups the named source `source` (a sign-in provider's) put `person` in with `groups` (names; a
		 * group of the source of that name is made when missing): only `SignInFlow` calls it, so a provider's groups
		 * change only through it.
		 */
		setSourceGroups: method(obj({ source: NamedSource, person: PersonId, groups: arr(str({ min: 1, max: 200 })) })),
		/** Takes `source`'s row of `person` in `group` away (another source's row keeps them in). */
		removeFromGroup: method(obj({ group: GroupId, person: PersonId, source: Source })),
		/**
		 * Takes `person` out of `group`: every row of theirs there but a provider's and a thing's (theirs to rewrite).
		 * With `caller` (`Group.removeMember`), its manager, checked at the write's turn; refused for no group.
		 */
		removeMember: method(obj({ group: GroupId, person: PersonId, caller: opt(Caller) })),
		/**
		 * Renames group `group` (`Group.renameGroup`); with `caller`, its manager, checked at the write's turn; refused
		 * for none.
		 */
		renameGroup: method(obj({ group: GroupId, name: str({ min: 1, max: 200 }), caller: opt(Caller) })),
		/**
		 * Removes group `group` (`Workspace.removeGroup` at `workspace`) in one commit: its memberships, every role row
		 * naming it, the invite links joining it and its row; its members stay persons. With `caller`, Share at
		 * `workspace` and the group's manager check, asked at the write's turn; refused for none.
		 */
		removeGroup: method(obj({ workspace: WorkspaceId, group: GroupId, caller: opt(Caller) })),
		/**
		 * Writes an invite link to `workspace`, or to `target`'s thing there (target §10; see `Workspace.invite`): giving
		 * `role`, for `uses` (1 when left out), valid `expires` ms (7 days when left out), joining `group`, made by `by` (a
		 * person or an agent, kept to check again at redemption; or an automated source), with the inviter's `note`;
		 * answers `<invite>.<secret>` and the link's id. With `caller` (`Workspace.invite`), Share there (and Admin on the
		 * thing) and the group's manager check asked at the write's turn.
		 */
		createInvite: method(
			obj({
				workspace: WorkspaceId,
				target: opt(ThingId),
				role: Rung,
				uses: opt(InviteUses),
				expires: opt(int({ min: 0 })),
				note: opt(str({ min: 1, max: 200 })),
				group: opt(GroupId),
				by: Source,
				caller: opt(Caller),
			}),
			obj({ link: str(), invite: str() }),
		),
		/**
		 * Open invite link `invite` made at `workspace`, as `<invite>.<secret>` to copy again; `null` for one gone, made
		 * elsewhere, expired, used up, waiting on its newcomer or made before secrets were kept. With `caller`
		 * (`Workspace.inviteLink`), refused unless they could make it now: Share there, Admin on its thing, the group's
		 * manager check.
		 */
		inviteLink: method(obj({ workspace: WorkspaceId, invite: str(), caller: opt(Caller) }), union([str(), nul()])),
		/**
		 * Ends invite link `invite`, made at `workspace`, at once (a newcomer mid-sign-in included: their sign-in is
		 * refused); `removePeople` also removes the role rows it wrote. With `caller` (`Workspace.revokeInvite`), Share
		 * there checked at the write's turn.
		 */
		revokeInvite: method(obj({ workspace: WorkspaceId, invite: str(), removePeople: bool(), caller: opt(Caller) })),
		/**
		 * Redeems invite link `link` (`<invite>.<secret>`) for signed-in person `person`, or for a new person named
		 * `name` (what they typed, trimmed): rechecked at the write's turn (its maker's Share there, its group's manager
		 * check), then given its role at its target (a higher row of theirs there kept) and its group joined. Answers `refused` with its reason, `asks` (no person and no name:
		 * nothing written), `joined` (the signed-in person), or `made` (the new person; for a one-use link the same one
		 * again until `spendInvite`, whatever name comes).
		 */
		redeemInvite: method(
			obj({ link: str({ max: 1000 }), person: opt(PersonId), name: opt(str({ min: 1, max: 200 })) }),
			Redeemed,
		),
		/**
		 * Spends one-use link `link`, marked with new person `person`, once their sign-in is issued: `spent` for the one
		 * completion that removes it, `lost` for any other (its sign-in must not stand).
		 */
		spendInvite: method(obj({ link: str({ max: 1000 }), person: PersonId }), Spent),
		/** The machine's owner, the person made at the store's first start: whom the owner link signs in as. */
		machineOwner: method(obj({}), PersonName),
		/**
		 * The cleanup when an automated source goes, one commit: what `source` wrote (role rows, group members, invite
		 * links), the groups it manages with all naming them, and the persons it made of whom nothing else is left. A
		 * person's or an agent's acts by hand are no source's (`manual`): never taken back.
		 */
		deleteEverythingFrom: method(obj({ source: CleanupSource })),
		/**
		 * The answer `caller` (a caller key) gets for `thing` in `workspace` now, as admission computes it (`null`:
		 * nothing). Not live.
		 */
		answerOf: method(
			obj({ workspace: WorkspaceId, thing: ThingOrWorkspaceId, callerKey: CallerKey }),
			union([Answer, nul()]),
		),
		/** Sets row `row`'s facts (see `Things.setFacts`). */
		setFacts: method(RowFactsArgs),
		/** The facts of each of `rows` the World holds (see `Things.factsOf`). */
		factsOf: method(obj({ rows: arr(ThingOrWorkspaceId) }), arr(WorldFacts)),
		/** Pi's id: the root workspace (see `Things.pi`). */
		pi: method(obj({}), WorkspaceId),
		/**
		 * Sets person `person`'s mark `mark` on row `row` to `value` (its fallback deletes it): checked against the
		 * declared mark (`ThingMarks`), refused unless the person is let in on the row in `workspace` (`MyMarks.set`).
		 */
		setMark: method(
			obj({ person: PersonId, workspace: WorkspaceId, row: ThingOrWorkspaceId, mark: str(), value: unknown() }),
		),
		/** Refuses unless `thing` is a live ordinary thing or its make is still pending. */
		checkRecordThing: method(obj({ thing: ThingId })),
		/** Reserves a record before its owner writes what it stands for, only on an eligible thing. */
		reserveRecord: method(ThingRecordRow, RecordReserveResult),
		/** Atomically promotes an exact reservation to its record while its thing stays eligible. */
		commitRecord: method(ThingRecordRow, RecordCommitResult),
		/** Reads one of `owner`'s reservations not committed, for its recovery at start. */
		pendingRecord: method(obj({ owner: PluginName }), union([ThingRecordRow, nul()])),
		/** Releases one exact reservation. */
		cancelPendingRecord: method(ThingRecordRow),
		/** Whether the exact record is committed, read on the store's transaction line behind any write in flight. */
		recordIsBound: method(ThingRecordRow, bool()),
		/** Removes one committed record (its owner's, of its thing). Safe to repeat. */
		removeRecord: method(ThingRecordRow),
		inboxPage: method(obj({ ...RequestInboxFields, person: PersonId }), StoredRequestPage),
		inboxActionablePage: method(obj({ ...RequestPageFields, person: PersonId }), StoredRequestPage),
		inboxCount: method(obj({ person: PersonId }), int()),
		sessionRequestPage: method(obj({ session: SessionId, page: SessionRequestPageArgs }), SessionRequestPage),
		readSessionRequest: method(obj({ session: SessionId, request: RequestId }), SessionRequestRow),
		raiseSessionRequest: method(obj({ session: SessionId, ask: SessionRequestRaise }), SessionRequestReceipt),
		withdrawSessionRequest: method(obj({ session: SessionId, request: RequestId }), SessionRequestReceipt),
		inboxChanges: queries(str(), { latest: obj({ person: PersonId }) }),
		requestAccessRevision: str(),
		requestDeletions: str(),
		requestRecipients: queries(bool(), { one: obj({ request: RequestId, person: PersonId }) }),
		requestHeads: queries(RequestHead, { one: obj({ request: RequestId }) }),
		requestOutcomes: queries(union([RequestOutcome, nul()]), { one: obj({ request: RequestId }) }),
		raise: method(obj({ ...ServerRequestFields, caller: opt(Caller) }), RaisedRequest),
		readRequest: method(obj({ request: RequestId, person: PersonId, at: opt(RequestReadAt) }), StoredRequestView),
		answerRequest: method(
			obj({ request: RequestId, person: PersonId, answer: RequestValue }),
			union([RequestOutcome, nul()]),
		),
		declineRequest: method(
			obj({ request: RequestId, person: PersonId, why: opt(RequestWhy) }),
			union([RequestOutcome, nul()]),
		),
		withdrawRequest: method(obj({ request: RequestId, person: PersonId }), RequestOutcome),
	},
});

/**
 * Records a plugin binds to a thing, on the things store's transaction line (atomic with the thing's make), for server
 * code: what the plugin keeps elsewhere is its own (the secrets plugin's encrypted values); the things layer keeps
 * which thing each belongs to and, when the thing is retired, runs its owner's step (`ThingCleanups`). Every argument
 * names its owner; a plugin reads and writes its own records only by convention (server code is trusted).
 */
export const ThingRecords = thingsPlugin.local("thing-records", {
	version: 1,
	params: {},
	members: {
		/** The committed records: `one` (an owner's by token on a thing), `ofThing` (an owner's on a thing, by token). */
		records: queries(ThingRecordRow, RECORD_QUERIES),
		/** Refuses unless `thing` can take a new record: a live ordinary thing, or one whose make is pending. */
		checkThing: method(obj({ thing: ThingId })),
		/** Reserves a record before its owner writes what it stands for. */
		reserve: method(ThingRecordRow, RecordReserveResult),
		/** Promotes an exact reservation to its record. */
		commit: method(ThingRecordRow, RecordCommitResult),
		/** One of `owner`'s reservations not committed, for its recovery at start. */
		pending: method(obj({ owner: PluginName }), union([ThingRecordRow, nul()])),
		/** Releases one exact reservation. */
		cancelPending: method(ThingRecordRow),
		/** Whether this exact record is committed, after an ambiguous commit delivery. */
		isBound: method(ThingRecordRow, bool()),
		/** Removes one committed record. */
		remove: method(ThingRecordRow),
	},
});

/**
 * The things layer for server code of any plugin (target §2, §4): making a thing (what `makeThing` calls, with names:
 * a local contract takes data, not tokens), deleting, renaming and naming one wherever it lives (a plugin's things it
 * keeps in step with the world outside: a plugin's machines at a service), the machine's owner, and the answer a caller
 * gets for a thing now. Trusted: server code only.
 */
export const Things = thingsPlugin.local("things", {
	version: 1,
	params: {},
	members: {
		raise: method(obj(ServerRequestFields), RaisedRequest),
		/**
		 * Makes a thing (see `ThingsStore.make`); answers its id. With `key`, its id derives from the key, so a thing
		 * deleted and made again comes back under the same id; a live one is answered and nothing made. With
		 * `fixed: true`, only in Pi and without a key: a fresh thing that cannot be moved or removed. With `kept` (in Pi,
		 * with a key, not fixed; target §8 "Kept things"): a thing kept in step with a config file, marked with its keeper,
		 * layer and file in its first commit, which commits only while `kept.generation` is the file's current one (else
		 * `staleConfig`, its `making`'s work undone); its kind's `making` gets `kept`. A live thing of the id is answered:
		 * one kept by `kept.keeper` from `kept.file` in Pi gets the claim's layer (written only when it differs, fenced
		 * the same way); any other (a plain keyed thing, one moved out of Pi) refuses (`keptOtherwise`).
		 */
		make: method(obj({ ...MAKE_FIELDS, ...SERVER_MAKE_OPTIONS }), obj({ thing: ThingId })),
		/** Makes a workspace (see `ThingsStore.makeWorkspace`); answers its id. */
		makeWorkspace: method(MakeArgs, obj({ workspace: WorkspaceId })),
		/**
		 * Deletes `thing` wherever it lives now (see `ThingsStore.remove`: its kind's `deleted` runs; a fixed one is
		 * refused); one gone already is left. Safe to repeat. With `kept`, a keeper's removal, one write in Pi: at its
		 * commit the thing must still be kept by `kept.keeper` from `kept.file` (else `keptChanged`, a thing gone meanwhile
		 * included) and `kept.generation` the file's current one (else `staleConfig`); either refusal removes nothing.
		 */
		remove: method(obj({ thing: ThingId, kept: opt(KeptRemoval) })),
		/** A keeper's live kept things from one file (`ofKeeper`: index `by_keeper`), in id order. */
		kept: queries(KeptRow, KEPT_QUERIES),
		/** Whether `thing` is kept, and by whom from where; `null`: not kept, or gone. One keyed read. */
		keptOf: method(obj({ thing: ThingId }), union([KeptFrom, nul()])),
		/**
		 * Whether a restore is under way now (`beginRestore` until `endRestore`): a keeper writes nothing meanwhile and
		 * passes again when it turns false.
		 */
		restoring: bool(),
		/** Renames `thing` wherever it lives; one gone is left. */
		rename: method(obj({ thing: ThingId, name: str({ min: 1, max: 200 }) })),
		/** `thing`'s name now; `null` once it is gone. */
		nameOf: method(obj({ thing: ThingId }), union([str(), nul()])),
		/** The machine's owner: the person this Pi is (`ThingsStore.machineOwner`). */
		owner: method(obj({}), PersonId),
		/**
		 * The answer caller `caller` (`callerKey` of its principal) gets for `thing` in `workspace` now; `null`: none.
		 */
		answerOf: method(
			obj({ workspace: WorkspaceId, thing: ThingOrWorkspaceId, callerKey: CallerKey }),
			union([Answer, nul()]),
		),
		/**
		 * Whether each of `workspaces` is archived now (the sessions start pass's check, target §8): its line on disk
		 * taken by an archive (a live line's ancestors are live, so none is archived from above); ids of no workspace,
		 * and of one below a removed workspace, are left out. Read by key from the lines and their paths' ancestors
		 * (two keyed reads), never through the World. Server code only: it has no bound of its own; a caller over the
		 * wire is bounded at its own method.
		 */
		archivedOf: method(obj({ workspaces: arr(WorkspaceId) }), arr(ArchivedOf)),
		/**
		 * Whether a workspace of workspace kind `kind` exists in this Pi, live or archived, not removed (one below a
		 * removed workspace counts as removed): a plugin's check before it makes the one workspace a fresh Pi comes with
		 * (target §8). Reads the kind's lines by its index, a page at a time, and their ancestors by key, stopping at the
		 * first that stands: in practice one page and one read. Server code only.
		 */
		hasWorkspaceOfKind: method(obj({ kind: KindName }), bool()),
		/**
		 * Puts the Pi in a restore by the plugin of thing kind `kind` (target §20, "The backup restores only a new Pi"):
		 * until `endRestore`, the things layer refuses every write of the things store (makes, before anything of
		 * theirs runs; removes, moves, renames, roles, people, marks, facts, the records plugins bind to things) and
		 * every method of a thing but those of kind `kind`, one that only reads too, saying a restore is in progress.
		 * State and lists stay readable. Begun on the store's transaction line: every write before it has committed
		 * (what a check read after it sees), every one after it is refused. Answers the restore's id; refused while
		 * another is under way. Ask it under a context nobody cancels (a caller cancelled before the answer gets the
		 * gate ended, but an answer lost after it would leave the gate up until the restart), and end it on every path
		 * but a restart: a restore that ends in a restart is never ended, the process goes with it. Server code only.
		 */
		beginRestore: method(obj({ kind: KindName }), obj({ restore: RestoreId })),
		/**
		 * Ends restore `restore` (a cancelled or failed one): writes are taken again, and the seeded things refused
		 * meanwhile are made. One not under way changes nothing.
		 */
		endRestore: method(obj({ restore: RestoreId })),
		/**
		 * Marks restore `restore` stuck, with why (`problem`, the restoring plugin's words): it failed in a way that
		 * leaves the Pi as it can't be undone (the backup's staged Pi marked, the mark not removable), so it is never
		 * ended and its gate stays until the restart. Kept with the gate, in memory, for whichever code of the restoring
		 * plugin runs now (one reloaded since included): `stuckRestore`. Refused for a restore not under way. Server
		 * code only.
		 */
		markRestoreStuck: method(obj({ restore: RestoreId, problem: Problem })),
		/** Why the restore under way is stuck (`markRestoreStuck`); `null` while none is under way or it isn't stuck. */
		stuckRestore: union([Problem, nul()]),
		/**
		 * Makes `app` the install's default app (target §21, "Home") only while none is set, in one write: a plugin's
		 * first start offering its app as home (the home plugin's `pi.home.app`). An owner's choice is
		 * never replaced: a default once set never goes back to none. Server code only.
		 */
		offerDefaultApp: method(obj({ app: ViewId })),
		/**
		 * Sets the facts of row `row` (a thing or a workspace) of kind `kind` (target §14, "Row facts, summaries and
		 * marks"): when it was last active, what it asks of its viewers, its summary (checked against the kind's
		 * summary in use: strict JSON of its schema). Written by the kind's plugin, in its server code: a row of another
		 * kind is refused. One commit; every list showing the row follows.
		 */
		setFacts: method(RowFactsArgs),
		/**
		 * The facts of each of `rows` (things or workspaces) as the World holds them: keyed reads of its cached lines, no
		 * SQL; a row it doesn't hold (archived, gone, never made) is left out. What a kind compares with the facts it
		 * derives at its start, publishing only those that differ (target §14).
		 */
		factsOf: method(obj({ rows: arr(ThingOrWorkspaceId) }), arr(WorldFacts)),
		/** Pi's id: the root workspace, made at the store's first start (its id names the Pi). */
		pi: method(obj({}), WorkspaceId),
		/** The kind of thing `thing` now (a keyed read of its row); `null`: no such thing. */
		kindOf: method(obj({ thing: ThingId }), union([KindName, nul()])),
		...RUNS_MEMBERS,
	},
});

/**
 * The workspace kind of workspace `workspace`, live: `null` while it has no line (not made yet, or removed). A
 * workspace's kind never changes, so a holder reads it once it is there. Server code only.
 */
export const WorkspaceKindOf = thingsPlugin.local("workspace-kind", {
	version: 1,
	params: { workspace: WorkspaceId },
	members: { kind: union([KindName, nul()]) },
});

/**
 * Request `request`'s outcome, live: `open` while it is open, its `RequestOutcome` as stored once settled, `gone` for no
 * such request or one a removal took (its workspace's, or its asking session's). A value, not an event: a holder that comes after the settlement (its server
 * restarted) reads it at once, so server code that raised a request (`raiseAsServer`, with a `key` to find it again)
 * follows its outcome by holding this. Server code only.
 */
export const RequestOutcomeOf = thingsPlugin.local("request-outcome", {
	version: 1,
	params: { request: RequestId },
	members: { outcome: union([obj({ kind: lit("open") }), obj({ kind: lit("gone") }), RequestOutcome]) },
});

/**
 * Whether a workspace of workspace kind `kind` exists in this Pi, live or archived, not removed (one below a removed
 * workspace counts as removed): `Things.hasWorkspaceOfKind`'s rule, live (target §20, "The backup restores only a new
 * Pi": the onboarding follows it while it offers a restore). Read again by the method's rule at each commit that may
 * change it: a line of the kind made, archived or restored, any line removed (a cut) or an archived one. Server code
 * only.
 */
export const HasWorkspaceOfKind = thingsPlugin.local("has-workspace-of-kind", {
	version: 1,
	params: { kind: KindName },
	members: { exists: bool() },
});

/**
 * Persons for other plugins' server code (target §10), a facade over the things store's (ERNDL-1290): their names, and
 * the people writes a sign-in makes (a person made by a provider, a provider's groups, an invite link redeemed and
 * spent, the machine's owner). Trusted: server code only.
 */
export const People = thingsPlugin.local("people", {
	version: 1,
	params: {},
	members: {
		persons: queries(PersonName, { ofIds: obj({ persons: arr(PersonId) }) }),
		/** Person `person`'s name now; `null` once they are gone. */
		named: method(obj({ person: PersonId }), union([PersonName, nul()])),
		/** The machine's owner, the person made at the store's first start: whom the owner link signs in as. */
		owner: method(obj({}), PersonName),
		/** Makes a person named `name`, made by `madeBy` (a sign-in provider's first sign-in of them); answers their id. */
		createPerson: method(obj({ name: str({ min: 1, max: 200 }), madeBy: Source }), PersonId),
		/** Reconciles one verified roster without granting access. Returns the local person of each enrolled subject. */
		syncPluginPeople: method(PluginPeopleSnapshot, arr(obj({ subject: str(), person: PersonId }))),
		/** Applies the verified group snapshot of a connected plugin. */
		syncPluginGroups: method(PluginGroupSnapshot),
		/** Sets the groups named source `source` puts `person` in (by name; see `ThingsStore.setSourceGroups`). */
		setSourceGroups: method(obj({ source: NamedSource, person: PersonId, groups: arr(str({ min: 1, max: 200 })) })),
		/** Redeems invite link `link` for a signed-in `person` or a newcomer named `name` (see `ThingsStore.redeemInvite`). */
		redeemInvite: method(
			obj({ link: str({ max: 1000 }), person: opt(PersonId), name: opt(str({ min: 1, max: 200 })) }),
			Redeemed,
		),
		/** Spends one-use link `link` for new person `person` once their sign-in is issued (see `ThingsStore.spendInvite`). */
		spendInvite: method(obj({ link: str({ max: 1000 }), person: PersonId }), Spent),
	},
});

/**
 * What a workspace gives one caller (`callerKey` of their principal): each thing they get anything for, by id. One
 * per caller and workspace, following the store's World; no live query. Server code only: nobody outside
 * names a caller.
 */
export const Gives = thingsPlugin.local("gives", {
	version: 1,
	params: { workspace: WorkspaceId, callerKey: CallerKey },
	members: { answers: map(Answer) },
});

/**
 * Whether `workspace` is on a path to where `caller` (`callerKey` of their principal) is present: where they are held
 * inert when not present themselves (target §8, "Inert ancestors"). One per caller and workspace, following the
 * store's World. Server code only.
 */
export const OnPath = thingsPlugin.local("on-path", {
	version: 1,
	params: { workspace: WorkspaceId, callerKey: CallerKey },
	members: { onPath: bool() },
});

/**
 * The persons who have a role at a live place at or below `workspace` (directly, through a group, on a thing there;
 * `""`: Pi, anywhere) or are owners, by id, sorted, live, whole: whom a plugin that lets people in from elsewhere lets
 * in. Server code only. Held, not host-lifetime: with no holder nothing computes it.
 */
export const RolePersons = thingsPlugin.local("role-persons", {
	version: 1,
	params: { workspace: WorkspaceId },
	members: { persons: arr(PersonId) },
});

/**
 * Pi's id, for an object held as `""` (`Workspace`, `SelectionList`, `ThingsList`'s admission): one object for every holder, the World's (Pi is
 * made before the World first opens and never goes, so its id is fixed for the store's life). Served with `Workspace`'s
 * sources (`workspace-object.ts`).
 */
export const PiWorkspace = thingsPlugin.local("pi-workspace", { version: 1, params: {}, members: { pi: WorkspaceId } });

/**
 * The id an object held for `workspace` (`Workspace`, `SelectionList`, `ThingsList`) is about: itself, or Pi's for
 * `PI_WORKSPACE` (`useWorkspace(PI_WORKSPACE)`).
 */
export function heldIdOf(workspace: WorkspaceId, self: Pick<AdmitSelf, "get">): Watchable<WorkspaceId> {
	return workspace === PI_WORKSPACE ? self.get(PiWorkspace, {}).pi : constant(workspace);
}

/**
 * What `workspace` gives `caller`, live, for a kind's object whose calls name another thing (Files and Terminals: a
 * machine); or, for `NEW_AGENTS`, what a new session's own agents get there (its models and machines, target §11). The
 * server (trusted code) is no party anywhere: nothing. Takes an object's or an admission's `self` (only
 * its `get`), so an admission decides from it too (the machine picker's).
 */
export function givesTo(
	self: Pick<Self, "get">,
	workspace: WorkspaceId,
	caller: Caller | typeof NEW_AGENTS,
): Watchable<Readonly<Record<string, Static<typeof Answer>>>> {
	// The new agents' caller key is the one text among the callers (a branded key does not narrow by `===`).
	if (typeof caller === "string") return self.get(Gives, { workspace, callerKey: caller }).answers;
	if (caller.kind === "server") return constant({});
	return self.get(Gives, { workspace, callerKey: callerKeyOf(caller) }).answers;
}

/**
 * Aborts `controller` once `lost` holds for `source`'s value (the current one included) or its watch ends, unless
 * `context` aborts first: how a kind's stream (a download, a terminal's bytes) holds what lets its caller in
 * (decision 25) and ends the moment that goes.
 */
export function abortWhen<T>(
	source: NativeWatchable<T>,
	lost: (value: T) => boolean,
	controller: AbortController,
	context: Context,
): void {
	const end = () => controller.abort();
	// `until` rejects when the watch ends (abort: what let the caller in is gone) or `context` ends (leave it be).
	void until(source, lost, context).then(end, () => {
		if (context.abortSignal?.aborted !== true) end();
	});
}

/**
 * `abortWhen` for the reference a stream's caller holds: aborts `controller` once `ref` fails, ends or no longer has
 * its member `member` (the tick that gave it was withheld).
 */
export function abortWhenLost<R extends { readonly state: NativeWatchable<RefState> }>(
	ref: R,
	member: keyof R,
	controller: AbortController,
	context: Context,
): void {
	const lost = (state: RefState) => state.kind === "failed" || state.kind === "ended" || ref[member] === undefined;
	abortWhen(ref.state, lost, controller, context);
}

/**
 * What the store's object hands admissions: attaching to its index (`Gives` follows it with `self.follow`; `undefined`
 * once the store object ended), the answer now, and whether it is still the store's. Through this registry, not a
 * reference to the store: an admission holds no reference of its own (a reference per holder cost kilobytes).
 */
export type AccessHandle = {
	readonly open: boolean;
	/** Whether a frozen recipient still has authority to respond. Changes follow `requestAccessRevision`. */
	mayRespondToRequest(head: RequestHead, person: PersonId): boolean;
	attach(
		workspace: WorkspaceId,
		asker: Asker,
		observer: FollowObserver<unknown>,
		context: Context,
	): Promise<Attachment | undefined>;
	/** The answer `caller` gets for `thing` in `workspace` now (`undefined`: nothing, or the store ended). Not live. */
	answer(
		workspace: WorkspaceId,
		thing: ThingId,
		caller: Caller,
		context: Context,
	): Promise<Static<typeof Answer> | undefined>;
	/**
	 * Attaches to a computed list's rows (`source`: which list, where, for whom; the list objects' sources follow it),
	 * its rows in the list's order; `undefined` once ended.
	 */
	rows(
		source: ComputedSource,
		observer: FollowObserver<unknown>,
		context: Context,
	): Promise<FollowAttachment<readonly unknown[]> | undefined>;
	/**
	 * Attaches to a keyed value for a caller (`source`: where one target sits, `Locate`; a Share list's head), live;
	 * `undefined` once ended.
	 */
	value(
		source: KeyedSource,
		observer: FollowObserver<unknown>,
		context: Context,
	): Promise<FollowAttachment<unknown> | undefined>;
	/**
	 * Attaches one screen to the Selection `source` names (its source object follows it, `selection-list.ts`): the
	 * view's rows (cached records, projected by the hold's `project`), re-pointed by `point`; `undefined` once ended.
	 */
	view(source: ViewSource, observer: OrderedValueObserver<Ref>, context: Context): Promise<ViewHold | undefined>;
	/**
	 * Attaches a `Workspace` hold to the children `source` names (`Workspace.children`): the World view the World
	 * builds for it, its rows the workspaces' cached lines (projected by the hold's `projectChild`); `undefined` once
	 * ended.
	 */
	children(
		source: ChildrenSource,
		observer: OrderedValueObserver<Ref>,
		context: Context,
	): Promise<ViewHold | undefined>;
	/**
	 * Attaches to the workspaces at or below `source`'s `under` where its asker has a role (`RolePlaces`, the World's
	 * view of them, `role-places.ts`), their rows by key; `undefined` once ended.
	 */
	rolePlaces(
		source: RolePlacesSource,
		observer: FollowObserver<unknown>,
		context: Context,
	): Promise<FollowAttachment<readonly RolePlaceRow[]> | undefined>;
	/**
	 * Attaches to one `TargetNames` workspaces side (`source`: its chunk's workspace ids, for whom; the World's view of
	 * them, `target-names-view.ts`), its rows by key; `undefined` once ended.
	 */
	targetWorkspaces(
		source: TargetWorkspacesSource,
		observer: FollowObserver<unknown>,
		context: Context,
	): Promise<FollowAttachment<readonly TargetWorkspace[]> | undefined>;
	/** Attaches to one `TargetNames` things side (see `targetWorkspaces`). */
	targetThings(
		source: TargetThingsSource,
		observer: FollowObserver<unknown>,
		context: Context,
	): Promise<FollowAttachment<readonly TargetThing[]> | undefined>;
	/**
	 * Attaches to whether `workspace` is on a path to where `asker` is present (`Workspace`'s inert admission);
	 * `undefined` once ended.
	 */
	onPath(
		workspace: WorkspaceId,
		asker: PathAsker,
		observer: FollowObserver<unknown>,
		context: Context,
	): Promise<FollowAttachment<boolean> | undefined>;
	/**
	 * Attaches to the pulse of workspace kind `kind`'s lines (`HasWorkspaceOfKind`, `pulses.ts`): a count raised at each
	 * commit that may change whether a workspace of the kind stands; `undefined` once ended.
	 */
	kindPulse(
		kind: KindName,
		observer: FollowObserver<unknown>,
		context: Context,
	): Promise<FollowAttachment<number> | undefined>;
	/**
	 * Attaches to the pulse of move `source` (`MovePreview`, `pulses.ts`): a count raised at each commit that can change
	 * its report; `undefined` once ended.
	 */
	movePulse(
		source: MovePulseSource,
		observer: FollowObserver<unknown>,
		context: Context,
	): Promise<FollowAttachment<number> | undefined>;
	/** Pi's id: fixed for the store's life (`Workspace { workspace: "" }` holds Pi). */
	pi(): WorkspaceId;
	/** Attaches to `workspace`'s line as `Workspace.info` shows it (`null`: none); `undefined` once ended. */
	line(
		workspace: WorkspaceId,
		observer: FollowObserver<unknown>,
		context: Context,
	): Promise<FollowAttachment<LineInfo | null> | undefined>;
	/** Attaches to `workspace`'s row facts as `Workspace.activity` shows them (`null`: none); `undefined` once ended. */
	activity(
		workspace: WorkspaceId,
		observer: FollowObserver<unknown>,
		context: Context,
	): Promise<FollowAttachment<WorkspaceActivity | null> | undefined>;
	/**
	 * Attaches to an archive list (`ArchivedList`), read from the store, the newest archived first; `undefined` once
	 * ended.
	 */
	archived(
		source: ArchivedSource,
		observer: FollowObserver<unknown>,
		context: Context,
	): Promise<FollowAttachment<readonly ArchivedRow[]> | undefined>;
	/** Attaches to what `caller` may do with `group` (`GroupAccess` follows it); `undefined` once ended. */
	group(
		group: GroupId,
		caller: Caller,
		observer: FollowObserver<unknown>,
		context: Context,
	): Promise<GroupAttachment | undefined>;
	/**
	 * Attaches to thing `thing`'s judgement as a thing of kind `kind` (`ThingBlocks` follows it): told at every commit
	 * touching its row and every policy install that changes it; `undefined` once ended.
	 */
	judged(
		thing: ThingId,
		kind: KindName,
		observer: FollowObserver<unknown>,
		context: Context,
	): Promise<FollowAttachment<Judged> | undefined>;
};

/**
 * How admissions reach the index: the store's object contributes its handle while it lives (decision 84), so a
 * reloaded store's index replaces the old one and nothing is module state. Composed: the one contribution, the things
 * store's (server code is trusted: no other plugin contributes a handle).
 */
export const AccessHandles = thingsPlugin.registry<AccessHandle, AccessHandle | undefined>("access", { version: 1 });

/**
 * The installed policy snapshot (target §4, "Policy"): the things store's, a changing native value, read-only (no write
 * method anywhere); `undefined` while the store isn't open. Composed: the store's one contribution.
 */
export const PolicySnapshots = thingsPlugin.registry<PolicyNow | undefined, PolicyNow | undefined>("policy", {
	version: 1,
});

/** A thing's judgement: its block (`null`: admitted) and its committed `runs` (`null`: none, or not set). */
export const Judged = obj({ block: union([nul(), BlockSchema]), runs: union([nul(), RunsStored]) });

/** A thing's judgement (see `Judged`). */
export type Judged = Static<typeof Judged>;

/**
 * Thing `thing`'s judgement as a thing of kind `kind`, live (target §4, "Policy"): what server admission, connection
 * gates and keepers read. A thing with no live row is `gone` whatever the policy. Server code only.
 */
export const ThingBlocks = thingsPlugin.local("blocks", {
	version: 1,
	params: { thing: ThingId, kind: KindName },
	members: { judged: Judged },
});

/**
 * The things keepers keep from config files, as each declares them (`keepThingsFrom(...).declarations`): the store
 * resolves them per id, the strongest layer's winning (`policy-store.ts`). Composed: the concatenation.
 */
export const KeptDeclarations = thingsPlugin.registry<readonly KeptDeclaration[], readonly KeptDeclaration[]>(
	"kept-declarations",
	{ version: 1 },
);

/**
 * The things a switch keeps while it is locked on (a plugin's MCP server and models): protected from removal while the
 * lock holds. Composed: the list.
 */
export const LockedKeeps = thingsPlugin.registry<LockedKeep, readonly LockedKeep[]>("locked-keeps", { version: 1 });

/**
 * Attaches to the World through the store's handle in `handles` (`self.registry(AccessHandles)`) with `attach`: waits
 * for an open handle (loading meanwhile, so admissions keep their decisions) and, when the handle it found ended
 * before it attached (a reload: the store's next object contributes its handle after this one's next attempt may
 * start), for the next one; never attaches to a World that ended. The caller's object retries on `handles`
 * (`self.retryOn`), so a store object that ends ends the attachment and this attaches again.
 */
export async function attachToWorld<A>(
	handles: NativeWatchable<AccessHandle | undefined>,
	attach: (handle: AccessHandle) => Promise<A | undefined>,
	context: Context,
): Promise<A> {
	for (;;) {
		const handle = await until(handles, (found) => found?.open === true, context);
		const attached = await attach(handle!);
		if (attached !== undefined) return attached;
	}
}

/**
 * A version of a kind the server binds (target §7): its contract's version and fingerprint, and the interface version
 * it implemented (none for a kind implementing none). A holder through an interface binds one of these (`thing-as.ts`).
 */
export type BindingIdentity = {
	readonly version: number;
	readonly fingerprint: string;
	readonly implements: InterfaceIdentity | undefined;
};

/** A version the server binds (see `BindingIdentity`), with its contract handle: what a holder binds it by. */
export type ServedBinding = BindingIdentity & { readonly contract: Contract };

/**
 * A kind as the server registered it (`thingServer`): its data, the versions it binds (its current one and each older
 * one its `accepts` serves with no refusal, oldest first), and its facts as policy reads them, built once.
 */
export type RegisteredKind = KindInfo & { readonly served: readonly ServedBinding[]; readonly policy: KindFacts };

/** Every registered kind, by name, each with its plugin (the first by plugin name wins a name; a second is reported). */
export const ThingKinds = thingsPlugin.registry<RegisteredKind, ReadonlyMap<KindName, TableItem<RegisteredKind>>>(
	"kinds",
	{ version: 1 },
);

/** An interface as its owner registered it (`thingInterface`): its name and every version's identity, oldest first. */
export type InterfaceEntry = {
	readonly name: KindName;
	readonly versions: readonly InterfaceIdentity[];
	/** Whether device policy may restrict the kinds implementing it (`thingInterface`'s `restrict`). */
	readonly restrict: boolean;
};

/**
 * Every interface's owner registration, by name, with its plugin (one plugin owns a name: its object `<name>.kind` is
 * served once).
 */
export const ThingInterfaces = thingsPlugin.registry<InterfaceEntry, ReadonlyMap<KindName, TableItem<InterfaceEntry>>>(
	"interfaces",
	{ version: 1 },
);

/**
 * Every registered workspace kind, by name, each with its plugin (`workspaceServer`'s: one plugin serves a name, its
 * object `<name>.kind`).
 */
export const WorkspaceKinds = thingsPlugin.registry<
	WorkspaceKindInfo,
	ReadonlyMap<KindName, TableItem<WorkspaceKindInfo>>
>("workspace-kinds", { version: 1 });

/** A kind's or workspace kind's hooks on the server, by its name (`thingServer`'s, `workspaceServer`'s). */
export type KindHook = RegisteredHooks & { readonly kind: KindName };

/** The kinds' and workspace kinds' hooks, by name (one name space: one plugin serves a name). */
export const KindHooks = thingsPlugin.registry<KindHook, ReadonlyMap<KindName, TableItem<KindHook>>>("kind-hooks", {
	version: 1,
});

/** Every declared mark, by name, each with its plugin (`serveMarks`: the first by plugin name wins a name). */
export const ThingMarks = thingsPlugin.registry<Mark, ReadonlyMap<string, TableItem<Mark>>>("marks", { version: 1 });

/**
 * Every registered Selection, by name, each with its plugin (`serveSelections`: the first by plugin name wins a
 * name): what a screen's `SelectionList` names.
 */
export const Selections = thingsPlugin.registry<Selection, ReadonlyMap<string, TableItem<Selection>>>("selections", {
	version: 1,
});

/**
 * A plugin's step for persons removed from the Pi (the cleanup of a source, an owner's removal): it clears what it
 * keeps of them (the sign-in plugin ends their sign-ins). The commit that removed them starts the things store's job
 * (`pi.things.sign-out`), whose run waits until at least one plugin contributed a step, then runs the step of each
 * contributor there at that moment, each looked up as it is called (a reloaded one runs its new code, one gone is
 * skipped), trying the whole attempt again until it succeeds; safe to repeat. So with no contributor (the sign-in
 * plugin off) the job waits, and a plugin contributing only after a removal ran gets no call for it. Kept apart from
 * `ThingCleanups`: no stored row names whose step a removed person needs, so the job can't wait for a given plugin,
 * and it runs on its own after the commit, not inside a thing's retirement. Contributor: a plugin keeping something
 * per person (the sign-in plugin); consumer: the things store.
 */
export type PersonsRemovedStep = (persons: readonly PersonId[], context: Context) => Promise<void>;

/** Every contributor's `PersonsRemovedStep`, by contributor (`contributorKey`), in plugin order. */
export const PersonsRemoved = thingsPlugin.registry<
	PersonsRemovedStep,
	ReadonlyMap<string, TableItem<PersonsRemovedStep>>
>("persons-removed", { version: 1 });

/** A workspace an archive, a restore or a removal changed, with its workspace kind (a session's: `pi.sessions.session`). */
export const ChangedWorkspace = obj({ workspace: WorkspaceId, kind: KindName });

/** What `ChangedWorkspace` holds. */
export type ChangedWorkspace = Static<typeof ChangedWorkspace>;

/**
 * What one commit did to workspaces, told to the plugins (`WorkspaceChanges`): `archived` (an archive took them: the
 * workspaces live in its subtree, `top` first, each after its parent), `restored` (a restore brought them back: what that
 * archive took, `top` first, then the archived workspaces between) or `removed` (a removal's sweep cleared one, deepest
 * first, the removed `top` last, archived ones too: one per change). A line below one a removal cut, waiting for its
 * sweep, is gone already: told only as removed. `top` is the workspace the archive, restore or removal named; a large
 * archive or restore comes in several changes of the same `top`, up to `WORKSPACE_CHANGE_MAX` workspaces each.
 */
export const WorkspaceChange = obj({
	change: oneOf("archived", "restored", "removed"),
	top: WorkspaceId,
	workspaces: arr(ChangedWorkspace),
});

/** What `WorkspaceChange` holds. */
export type WorkspaceChange = {
	readonly change: "archived" | "restored" | "removed";
	readonly top: WorkspaceId;
	readonly workspaces: readonly ChangedWorkspace[];
};

/** The most workspaces one `WorkspaceChange` names: a larger archive or restore is told in several, in order. */
export const WORKSPACE_CHANGE_MAX = 500;

/**
 * A plugin's handler of workspace changes (target §8, "Telling plugins"): it clears or stops what it keeps per
 * workspace (a session's browser profile, a cache folder). Each commit archiving, restoring or removing workspaces
 * queues its change for every handler contributed at that moment, by `owner` (the plugin's declared name); the things
 * store tells each handler its changes one at a time, in commit order, as the server, after the commit, each call in a
 * scoped root of its own (`context`: its holds released at the call's end). A change is told only for the workspaces it
 * still holds for then (an archive's those not live again, a restore's those live; a removal's always), so one queued
 * while the handler was away tells no state its workspace left since. A handler that throws is called again with the
 * same change, with backoff, until it answers; changes queued for an owner whose handler is gone (its plugin off,
 * reloading, the server down) wait until it is back. So each change reaches it at least once (again after a crash
 * before its answer, or a stop or reload of the things store aborting its context, which it heeds): safe to repeat. A
 * plugin off at the commit gets nothing for it: at its start it reads what it keeps with `Things.archivedOf` (ids left
 * out are removed). Contributor: a plugin keeping something per workspace or session outside the things store (none
 * built in yet); consumer: the things store.
 */
export type WorkspaceChangeHandler = {
	readonly owner: PluginName;
	changed(change: WorkspaceChange, context: Ctx<PiRoamPrincipal>): Promise<void>;
};

/** Every owner's `WorkspaceChangeHandler`, by owner (the first by plugin name; a second for one owner is reported). */
export const WorkspaceChanges = thingsPlugin.registry<
	WorkspaceChangeHandler,
	ReadonlyMap<string, TableItem<WorkspaceChangeHandler>>
>("workspace-changes", { version: 1 });

/** Sends a request delivery to the worker owning the asking conversation. */
type SessionDelivery = {
	deliver(
		session: SessionId,
		delivery: SessionRequestDelivery,
		context: Ctx<PiRoamPrincipal>,
	): Promise<SessionRequestDeliveryResult>;
	/** The session's main conversation now (`DurableIdText`), where an elevation's end goes; gone for a session that isn't. */
	main(
		session: SessionId,
		context: Ctx<PiRoamPrincipal>,
	): Promise<{ readonly kind: "main"; readonly conversation: string } | { readonly kind: "gone" }>;
};

/** The sessions plugin's bridge for persisted request delivery. */
export const SessionDeliveries = thingsPlugin.registry<SessionDelivery, SessionDelivery | undefined>(
	"session-deliveries",
	{
		version: 1,
	},
);

/**
 * The step of the plugin owning records bound to a thing (`ThingRecords`) once the thing is deleted: it clears what it
 * keeps for those records (the secrets plugin retires the encrypted values) and removes them. The things store's
 * retirement of the thing (`pi.things.retire`) runs it, as the server, for each owner holding a record of the thing,
 * after the kind's `deleted` hook, and waits for an owner's entry until its plugin contributes it: a thing's records
 * are cleared even when their owner loads after the thing went. Kept apart from `PersonsRemoved`: it is keyed by the
 * owners of stored records and runs inside the thing's own retirement. Safe to repeat (a failure runs the retirement
 * again). Contributor: a plugin binding records to things (the secrets plugin); consumer: the things store.
 */
export type ThingCleanup = {
	readonly owner: PluginName;
	retire(thing: ThingId, context: Ctx<PiRoamPrincipal>): Promise<void>;
};

/** Every owner's `ThingCleanup`, by owner (the first by plugin name; a second for one owner is reported). */
export const ThingCleanups = thingsPlugin.registry<ThingCleanup, ReadonlyMap<string, TableItem<ThingCleanup>>>(
	"thing-cleanups",
	{ version: 1 },
);

/**
 * Whether caller `caller` (a caller key) has the owner flag now: a person whose row has it (several persons may), read
 * live from the things store; never a session's agent or the server. What `admitOwner` derives from. Server code only.
 */
export const OwnerAccess = thingsPlugin.local("owner-access", {
	version: 1,
	params: { callerKey: CallerKey },
	members: { owner: bool() },
});

/**
 * What caller `caller` (a caller key) may do with group `group` (target §10): `change` its members (the manager check),
 * `see` it (a manager, an owner, a member, or one it is present for: the group presence), or `none`; followed live
 * through the World's group views. What `Group`'s admission derives from. Server code only.
 */
export const GroupAccess = thingsPlugin.local("group-access", {
	version: 1,
	params: { group: GroupId, callerKey: CallerKey },
	members: { access: oneOf("change", "see", "none") },
});

/**
 * The seeded thing of a kind (target §3's `seed`) for server code of any plugin: `thing` its id, live (`""` while it is
 * made). Deleted (its last link gone), it is made again in Pi at once and `thing` names the new one.
 */
export const OneThing = thingsPlugin.local("one", {
	version: 1,
	params: { kind: KindName },
	members: { thing: ThingId },
});
