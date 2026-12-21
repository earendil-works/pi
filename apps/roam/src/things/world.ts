// The World: the things store's tables in memory (Chord's cached tables, `caches.ts`) with the rules computed over them
// and the views that follow them, in the store's object. It replaces the hand-made access index: nothing is loaded or
// forgotten, nothing is read again after a commit; a write tells nothing by hand, the caches' change feed says which
// rows changed. This part answers what a workspace gives a caller (`Gives`, every admission's source) and what a caller
// may do with a group (`GroupAccess`), through the access rules (`access-rules.ts`) over its memos; and it keeps the
// views (`world-views.ts`: the Selections and children lists), the computed lists and `Locate`'s answers
// (`world-rows.ts`, `list-rows.ts`) current, each asker's paths to presence (`presence-paths.ts`: what `Workspace`'s
// inert admission and a children list read) and the workspaces' lines `Workspace.info` follows (`line-infos.ts`). The
// pickers are computed lists too (`picker.ts`), asked again by every presence change: the persons and groups whole, the
// agents a view paged on the wire, a session's activity moving its agent's row by key.
//
// What a workspace has available (`WorkspaceAccess`: the things living there or coming down) is computed from its
// parent's and its own entries (`entries.ts`, three keyed cache reads) and memoized only where it is asked again and
// again: at a workspace
// with workspaces below it (whose children ask for it) and at one a view watches. Every other one (a session nobody
// holds) is computed when asked and not kept, so memory follows the containers and the views, never the leaves. A
// commit's changed rows drop the memos at and below the workspace they are in, through the memo tree (only the rows
// that decide access: an activity report or a summary drops nothing), and ask the views at and below it, found by key
// (each watched workspace is filed under its ancestors); a renamed thing patches its answer in the views where it is
// available; a person's groups ask their views. Each caller's role per workspace (`roleAt`, target §11) is memoized too,
// per caller and workspace, until a commit changes it: a role row of one of their parties at or above it, a line's
// Private flag or place, their groups. A role row changed at P (on a workspace, or on a thing living at P) asks only the
// views at and below P of callers who count as its party: holders whose rung changed are told new answers, the rest
// nothing (each walk counted: `WORLD_ROLE_WALKS`). Nothing walks what a change can't reach. A view told only a changed
// answer, as a new object, and an unchanged thing's answer keeps its object (Chord compares by identity first).
//
// The World follows every commit of the store once, with all of the caches it changed (`apply`, the store's
// `self.subscribeCommit`), inside the commit's publication: memos dropped, views asked and told, all in that commit,
// before the write that made it answers. Its one work outside a commit is time: rows its views hold through a time
// window leave when the window ends, on the World's own timer (`world-views.ts`'s queue, `expiries.ts`; the clock comes
// in `WorldSources.clock`). A write's own checks are no question of the World's: they run in the write's commit step
// over the caches through the step (`access-rules.ts`), so nothing here is a queue.

import {
	type CachedChange,
	ChordError,
	type CommitChanges,
	type Context,
	type EpochMs,
	type FollowAttachment,
	type FollowObserver,
	type GroupId,
	type KindName,
	type ManagedByKey,
	type OrderedValueObserver,
	type PartyKey,
	type PersonId,
	reportError,
	type SessionId,
	type TableItem,
	type ThingId,
	type ThingOrWorkspaceId,
	type WorkspaceId,
	type WorkspacePath,
} from "@earendil-works/pi-roam/v1";
import {
	AccessRules,
	computeAccess,
	type GroupAccess,
	type MakesBasis,
	partyKeysOf,
	type RoleMemo,
	type Who,
} from "./access-rules.ts";
import type { ArchivedRead, ArchivedSource } from "./archived-lists.ts";
import type { Caches, PartyRowLine, PlaceLine, SwitchLine, ThingLine, WorkspaceLine } from "./caches.ts";
import { type Asker, SERVER } from "./callers.ts";
import type { Judged } from "./contract.server.ts";
import { asThing, asWorkspace, type Caller, callerKeyOf, partyKey, partyOf, sessionOf } from "./contract.ts";
import { personOf } from "./entries.ts";
import { Expiries, type WorldClock } from "./expiries.ts";
import { FiledBelow } from "./filed-below.ts";
import { addTo, removeFrom } from "./keyed-sets.ts";
import { type LineInfo, LineInfos } from "./line-infos.ts";
import { type ComputedSource, type KeyedSource, type ListReads, rowsSpecOf } from "./list-rows.ts";
import { type ArchivedWatch, ListWatches } from "./list-watches.ts";
import { type ArchivedRow, ArchivedRowOrder, type LinkRow, type PiLinkRow, type RolePlaceRow } from "./lists.ts";
import { locatedOf, type PlaceSource, placedOf, placesOf } from "./located.ts";
import type { Kinds } from "./lookup.ts";
import { type MakeCatalog, type MakeRefusal, policyChangesOf, sameCatalog } from "./makes.ts";
import type { Mark } from "./marks.ts";
import type { InviteId } from "./people.ts";
import { newestFirst, type PickerSource } from "./picker.ts";
import { thingsPlugin } from "./plugin.ts";
import { bindsServer, type PolicyNow } from "./policy.ts";
import { sameRuns, type ThingRuns } from "./policy-compile.ts";
import { type PathAsker, PresencePaths } from "./presence-paths.ts";
import { partyInherited } from "./previews.ts";
import { type MovePulseSource, Pulses } from "./pulses.ts";
import type { RoleAnswer } from "./role-at.ts";
import { rolePersons } from "./role-persons.ts";
import { type RolePlacesChange, type RolePlacesSource, RolePlacesView } from "./role-places.ts";
import { type Answer, GONE, sameAnswer, type ThingHere, thingAnswerOf, type WorkspaceAccess } from "./rules.ts";
import { admin } from "./rungs.ts";
import { judgedOf } from "./runs-facts.ts";
import type { Selection, Viewer, ViewShape, ViewSpec } from "./selection-spec.ts";
import type { SummaryReads } from "./summaries.ts";
import { NO_PARENT, pathOf as pathOfText } from "./tables.ts";
import type { TargetThing, TargetWorkspace } from "./target-names.ts";
import {
	type AnyTargetNamesView,
	TARGET_NAMES_ASKS,
	TARGET_NAMES_PATCHES,
	type TargetThingsSource,
	type TargetWorkspacesSource,
	thingsView,
	workspacesView,
} from "./target-names-view.ts";
import type { WorkspaceActivity } from "./workspace.ts";
import { type AskedSource, type RowKey, RowsSource, type Shows, sorted, ValueSource } from "./world-rows.ts";
import type { Ref, ViewerState } from "./world-view.ts";
import { type ViewHold, Views } from "./world-views.ts";

/** The views the World builds itself, named as the things layer's (beside registered Selections, in one map). */
const CHILDREN_VIEW = thingsPlugin.id("children");

/** The telemetry names this module counts under, the things layer's (target §2, "Names"). */
const WORLD_ATTACHES = thingsPlugin.id("world-attaches");
const WORLD_ARCHIVED = thingsPlugin.id("world-archived");
const PICKER_READS = thingsPlugin.id("picker-reads");
const ARCHIVED_SEEKS = thingsPlugin.id("archived-seeks");
const WORLD_APPLY = thingsPlugin.id("world-apply");
const WORLD_LISTS = thingsPlugin.id("world-lists");
const WORLD_PATCHES = thingsPlugin.id("world-patches");
const WORLD_RENAMES = thingsPlugin.id("world-renames");
const WORLD_ASKS = thingsPlugin.id("world-asks");
const WORLD_GROUP_ASKS = thingsPlugin.id("world-group-asks");
const WORLD_COMPUTES = thingsPlugin.id("world-computes");
const WORLD_REJUDGED = thingsPlugin.id("world-rejudged");
/** The (view, thing) pairs a judgement change routed to be answered again (the work of a re-judge, changed or not). */
export const WORLD_REJUDGE_ROUTED = thingsPlugin.id("world-rejudge-routed");

/**
 * What one policy install changed (`policyChanged`, the one entry point for a new snapshot): the kinds and things whose
 * rows are judged again, whether a make refusal of the catalog changed, and the kinds entering or leaving the locked
 * set (a lock's seed comes down through every hide and quiet place: what a workspace has available changes).
 */
export type PolicyChange = {
	/** Kinds whose rows and answers are judged again. */
	readonly kinds: ReadonlySet<KindName>;
	/** Things whose rows are judged again (a declaration changed, a lock's state within the locked set). */
	readonly things: ReadonlySet<ThingId>;
	/** Whether a make refusal of the catalog changed (`invalid`, `make`, a lock): workspaces' `makes` asked again. */
	readonly catalog: boolean;
	/** Kinds entering or leaving the locked set (`gates` and `locked`): the access memos dropped, every view asked. */
	readonly access: ReadonlySet<KindName>;
};

/** What a workspace gives a caller: each thing with an answer, by thing id. */
export type Answers = Readonly<Record<string, Answer>>;

/** An attached group view: the caller's access to the group now, and how to stop. */
export type GroupAttachment = { readonly value: GroupAccess; detach(): void };

/** An attached watcher: the answers now, and how to stop. */
export type Attachment = { readonly value: Answers; detach(): void };

/** A workspace's memo: what it ends up with, and its parent (the memos form a tree, closed upwards). */
type Memo = {
	readonly access: WorkspaceAccess;
	readonly parent: WorkspaceId;
};

/**
 * One attached watcher of what a workspace gives a caller (a `Gives`): its observer, the answers last told, and the
 * party keys it is filed under (the caller's parties when attached or last asked: a role row of one of them asks it).
 */
type View = {
	readonly workspace: WorkspaceId;
	readonly caller: Asker;
	readonly observer: FollowObserver<unknown>;
	last: Answers;
	makes: MakesBasis | undefined;
	parties: readonly PartyKey[];
};

/** A viewer the rules are read for: anyone but the server (who sees every line). */
type ListViewer = Exclude<Viewer, { readonly kind: "server" }>;

/**
 * The key a list viewer's memoized roles are kept under: a person's and a session's agents' their caller key (`callerKeyOf`,
 * the same memos as their own questions'), a group alone its own.
 */
function viewerMemoKey(viewer: ListViewer): string {
	return viewer.kind === "group" ? `group:${viewer.group}` : callerKeyOf(viewer);
}

/** No readers of a party (`#readersIn`). */
const NO_READERS: ReadonlySet<never> = new Set();

/**
 * One caller's memoized roles: the parties they counted as when memoized, and their role per workspace with that
 * workspace's path text (what a role row's drop compares, with no read: a move drops every memo).
 */
type RoleMemos = {
	readonly parties: readonly PartyKey[];
	readonly at: Map<WorkspaceId, { readonly role: RoleAnswer; readonly path: WorkspacePath }>;
};

/**
 * A role row changed: its party, the workspace it holds at and below (its own, or its thing's place), and whether it
 * is a thing's (deciding nobody's presence in a workspace).
 */
type RoleChange = { readonly party: PartyKey; readonly place: WorkspaceId; readonly onThing: boolean };

/**
 * One attached group view (`GroupAccess`): what `caller` may do with group `group`; the workspaces whose change can
 * change its answer (where it looked), the keys a commit must touch to change it besides those (the group's party key,
 * the caller's, its person's id and their groups' keys), where the group and the caller meet (kept while neither's
 * placements change: `meetings`), and what it told last.
 */
type GroupView = {
	readonly group: GroupId;
	readonly caller: Caller;
	readonly observer: FollowObserver<unknown>;
	looked: ReadonlySet<WorkspaceId>;
	keys: ReadonlySet<PartyKey | PersonId>;
	meetings: ReadonlySet<WorkspaceId>;
	last: GroupAccess;
};

/** One op of a followed value's change (Chord's delta op; its module is not part of the API). */
type Op = Extract<Parameters<FollowObserver<unknown>["advance"]>[0], { readonly kind: "value" }>["ops"][number];

/**
 * What a commit changed that decides access: workspaces, things renamed, persons, parties; and the watched
 * workspaces whose line or an ancestor's was made or moved (filed again once, from their final path).
 */
type Pending = {
	readonly workspaces: Set<WorkspaceId>;
	readonly refiled: Set<WorkspaceId>;
	/**
	 * Whether what decides presence changed (a line made, moved, gone or changed in what decides access; a role row, a
	 * person, a group or a group's member): whom a session's agent is named for may have changed.
	 */
	presence: boolean;
	/** The sessions whose agents' elevations were granted, renewed or gone: their docks' lists are asked again. */
	readonly elevatedSessions: Set<SessionId>;
	/**
	 * Whether every dock's list is asked again: a place renamed or a person renamed or removed (a dock names places and
	 * givers), or a line deciding where anyone stands moved or made Private (rare).
	 */
	docksAll: boolean;
	/** The parties whose elevation was renewed (its end or giver alone): their rows where lists show them, by key. */
	readonly renewedParties: Set<PartyKey>;
	/** The role rows changed: asked of the views of their parties at and below their place. */
	readonly roles: RoleChange[];
	/** The sessions whose line was made, gone or back: an agent row may appear or go in any list of parties. */
	readonly sessions: Set<SessionId>;
	/**
	 * Party keys of the persons who became or stopped being an owner (made or gone as one too): every people list has
	 * owners' rows.
	 */
	readonly owners: Set<PartyKey>;
	readonly renamed: Set<ThingId>;
	/** The workspaces whose invite links changed: their links lists are asked again. */
	readonly invites: Set<WorkspaceId>;
	/** Things whose fields a list row shows changed (name, view, fixed mark, kept layer). */
	readonly shown: Set<ThingId>;
	readonly persons: Set<PersonId>;
	readonly parties: Set<PartyKey>;
	/**
	 * The parties whose row a list shows may change with no access changing where it is shown: their label. The lists
	 * showing them are patched (by key).
	 */
	readonly labels: Set<PartyKey>;
	/** The agents of the sessions whose activity changed: an agents picker's newest-first order (patched by key). */
	readonly active: Set<PartyKey>;
	/**
	 * Things judged again (what they run or their keeper changed, or the policy of their kind or their declaration): their
	 * answers re-answered by key where they are available, their list rows patched, their `ThingBlocks` told.
	 */
	readonly judged: Set<ThingId>;
	/** Things made or gone: only their `ThingBlocks` watchers are told (a view's answers follow their place). */
	readonly blocks: Set<ThingId>;
};

/** What a commit changed that the `TargetNames` sides read (`apply`'s part, `#askTargetNames`). */
type TargetNamesChanges = {
	readonly lines: readonly CachedChange<WorkspaceLine>[];
	readonly roles: readonly CachedChange<PartyRowLine>[];
	readonly places: readonly CachedChange<PlaceLine>[];
	readonly things: readonly CachedChange<ThingLine>[];
	/** A thing's switches (hidden or shown at a workspace): a things side's `at` reads them. */
	readonly switches: readonly CachedChange<SwitchLine>[];
};

const NO_ANSWERS: Answers = {};
const NO_WORKSPACES: ReadonlySet<WorkspaceId> = new Set();
const NO_KEYS: ReadonlySet<PartyKey | PersonId> = new Set();

/**
 * What a World reads besides its caches, now: the kinds, the Make catalog, the declared marks, each kind's summary in
 * use (the store's, `summaries.ts`), the registered Selections (`Selections`), and its clock (time windows).
 */
export type WorldSources = {
	readonly kinds: () => Kinds;
	/**
	 * The policy installed now: read when the World is made and when the kinds change (the store installs a new
	 * registration's policy with it); `policyChanged` tells each later one.
	 */
	readonly policy: () => PolicyNow;
	readonly catalog: () => MakeCatalog;
	readonly marks: () => ReadonlyMap<string, TableItem<Mark>>;
	readonly summaries: SummaryReads;
	readonly selections: () => ReadonlyMap<string, TableItem<Selection>>;
	/** Whether a roster group manager's source is verified now. */
	readonly verifiedGroupSource: (key: ManagedByKey) => boolean;
	/**
	 * Reads an archive list in a transaction of the store's, calling `started` as its turn on the line comes and
	 * `depends` with what the read depended on besides, before the transaction ends (`archived-lists.ts`).
	 */
	readonly archived: (source: ArchivedRead, read: ArchivedReading) => Promise<ArchivedRow[]>;
	/** What the views' time windows are measured against, and their timer (`expiries.ts`). */
	readonly clock: WorldClock;
	/** The machine's owner, the person the owner link signs in as (All people marks them: `machineOwner`). */
	readonly machineOwner: () => PersonId;
};

/**
 * Which children list a `Workspace` hold asks for: whose children, as whom (a person, a session's agent, or the
 * server).
 */
export type ChildrenSource = { readonly workspace: WorkspaceId; readonly viewer: ChildrenViewer };

/** Whose eyes a children list sees with (see `ChildrenSource`). */
export type ChildrenViewer = PathAsker | { readonly kind: "server" };

/** What an archive list's read tells as it goes (see `WorldSources.archived`). */
export type ArchivedReading = {
	started(): void;
	depends(depends: ReadonlySet<ThingOrWorkspaceId>): void;
};

/** An attached archive list: what it reads, whom it tells, whether it is still held. */
type ArchivedList = {
	readonly source: ArchivedRead;
	/** Its filing (`list-watches.ts`). */
	readonly watch: ArchivedWatch;
	readonly observer: FollowObserver<unknown>;
	attached: boolean;
	/** Whether a read is asked whose turn on the store's line hasn't come yet. */
	queued: boolean;
};

/**
 * What a children list is (`Workspace.children`): every workspace line right in the workspace, of a registered kind
 * or not (a level never loses a workspace whose plugin went: what is below it stays reachable), by key alone (a whole
 * list: the page sorts by name).
 */
const CHILDREN: ViewShape = { rows: { kind: "lines" }, depth: "here", sort: [] };

/** Which registered Selection one screen asks for, as whom (a person, or the server), under which workspace. */
export type ViewSource = {
	readonly selection: string;
	readonly viewer: SelectionViewer;
	readonly workspace: WorkspaceId;
};

/** Whose eyes a registered Selection is seen with: its holder's, a person or the server. */
export type SelectionViewer = Extract<Viewer, { readonly kind: "person" | "server" }>;

/** The World of one store object: `attach` for `Gives`, `attachGroup` for `GroupAccess`, `views` for lists. */
export class World {
	readonly c: Caches;
	readonly #kinds: () => Kinds;
	/** Builds the make catalog from the kinds and workspace kinds now (`catalogChanged`, `kindsChanged`). */
	readonly #makeCatalog: () => MakeCatalog;
	#catalog: MakeCatalog | undefined;
	readonly #selections: () => ReadonlyMap<string, TableItem<Selection>>;
	readonly #verifiedGroupSource: (key: ManagedByKey) => boolean;
	/** The store attempt's context: what the World's own work after commits runs under. */
	readonly #context: Context;
	readonly #memos = new Map<WorkspaceId, Memo>();
	/** The memoized workspaces by parent: what a change drops below a workspace, by key. */
	readonly #memoKids = new Map<WorkspaceId, Set<WorkspaceId>>();
	/** Each caller's memoized roles per workspace (`RoleMemos`). */
	readonly #roles = new Map<string, RoleMemos>();
	/** The callers whose memoized roles count a party, by its key: what a role row of it drops. */
	readonly #rolesOf = new Map<PartyKey, Set<string>>();
	/** The callers with a memoized role at each workspace: what goes when it is no longer kept (`#forget`). */
	readonly #rolesAt = new Map<WorkspaceId, Set<string>>();
	/**
	 * How many holds each caller (by its memo key) has open: views, lists, group views, paths, Selection viewers. Only a
	 * caller holding something is asked again, so only theirs are memoized; the last hold takes their memos.
	 */
	readonly #holds = new Map<string, number>();
	/** Each list viewer as the rules read it, kept while its parties stand (`#viewerWho`). */
	readonly #viewers = new WeakMap<ViewerState, { readonly parties: readonly PartyKey[]; readonly who: Who }>();
	readonly #views = new Set<View>();
	readonly #viewsAt = new Map<WorkspaceId, Set<View>>();
	readonly #viewsOf = new Map<string, Set<View>>();
	/** The `Gives` views by the party keys their callers count as: what a role row of a party asks. */
	readonly #viewsByParty = new Map<PartyKey, Set<View>>();
	readonly #groupViews = new Set<GroupView>();
	readonly #groupViewsAt = new Map<string, Set<GroupView>>();
	readonly #groupViewsOf = new Map<string, Set<GroupView>>();
	/**
	 * The computed sources (`world-rows.ts`: the lists' rows, `Locate`'s answers), by workspace and by person: asked
	 * as the `Gives` views are.
	 */
	readonly #lists = new Set<AskedSource>();
	/** What asks the paths to presence and the archive lists again (`list-watches.ts`). */
	readonly #watches = new ListWatches();
	/** The askers' paths to presence held (`presence-paths.ts`): inert holds and children lists read them. */
	readonly #paths: PresencePaths;
	/** The workspaces' lines as `Workspace.info` follows them (`line-infos.ts`). */
	readonly #infos: LineInfos;
	/** The attached archive lists (read from the store). */
	readonly #archived = new Set<ArchivedList>();
	/** Reads an archive list's rows at the store's turn (`archived-lists.ts`). */
	readonly #readArchived: (source: ArchivedRead, read: ArchivedReading) => Promise<ArchivedRow[]>;
	readonly #listsAt = new Map<WorkspaceId, Set<AskedSource>>();
	/**
	 * The pickers' sources among them by purpose (`PickerList`'s, and `"agents"`: `AgentsPicker`'s view): asked again by
	 * every presence change, never by what a workspace has available.
	 */
	readonly #pickers = new Map<AskedSource, PickerSource["purpose"] | "agents">();
	/**
	 * The agents pickers among them ordered newest first (nothing searched): a session's activity moves its agent's row
	 * there, and in no other list (by name its rank is the same, and it decides nobody's access).
	 */
	readonly #newestFirst = new Set<AskedSource>();
	/**
	 * The invite links lists among them (`InviteLinks`): asked again by a link or a row of theirs at their workspace,
	 * any name changed (they show names, never patched by key), and their earliest link's expiry (`#linkExpiries`).
	 */
	readonly #links = new Set<RowsSource>();
	/**
	 * The Pi-wide lists among them (the owners' `AllInviteLinks`, `AllGroups` and `AllPeople`; the server's
	 * `RolePersons`), filed at Pi: asked again whole by any change of links, role rows, presence (groups and their
	 * members), names or workspaces anywhere.
	 */
	readonly #everywhere = new Set<AskedSource>();
	/**
	 * The selected links' people lists among them (`InviteLink`), with their link: asked again as the links lists are
	 * (`#showsLinks`), and at their link's expiry.
	 */
	readonly #linkPeople = new Map<RowsSource, InviteId>();
	/**
	 * The confirmations' previews among them (`InviteAgents`, `PrivatePreview`), filed at their
	 * workspace: asked again by anything available there changing (a watched workspace) and by every presence change
	 * (role rows, groups, members: the rows they walk), as the pickers are; one per open sheet.
	 */
	readonly #previews = new Set<AskedSource>();
	/** The session docks' lists (`SessionElevations`), by their session (`#askDocks`), and each one's session. */
	readonly #docks = new Map<SessionId, Set<AskedSource>>();
	readonly #dockOf = new Map<AskedSource, SessionId>();
	/** The Share lists of a thing (`ShareList` with a `thing`), by it: asked again whole when it is judged again. */
	readonly #thingShares = new Map<ThingId, Set<AskedSource>>();
	/** The pulses of the values read from the store (`MovePreview`'s report, `HasWorkspaceOfKind`; `pulses.ts`). */
	readonly #pulses: Pulses;
	/** When each invite links list's earliest link expires: it is asked again then. */
	readonly #linkExpiries: Expiries<RowsSource, null>;
	/** The World's clock (an invite link's expiry). */
	readonly #clock: WorldClock;
	/** The machine's owner (`WorldSources.machineOwner`). */
	readonly #machineOwner: () => PersonId;
	/** The computed lists by their asker's party key (a person's, a session's agents'): what a role row of theirs asks. */
	readonly #listsOf = new Map<PartyKey, Set<AskedSource>>();
	/**
	 * The keyed values of where a thing lives (`ThingPlace`) by their thing: each is filed at the thing's place, so a
	 * place row made or moved files it at the new one (`#movePlaced`).
	 */
	readonly #placed = new Map<ThingId, Set<ValueSource>>();
	/**
	 * The held `RolePlaces` views (`role-places.ts`): by their asker's party key (what a role row of theirs reaches), by
	 * the workspaces each is filed at (its `under` and its roots; what a line's change at or below them reaches), those
	 * filed below their ancestors (what a change above them reaches), and where each is filed.
	 */
	readonly #rolePlaces = new Set<RolePlacesView>();
	/** The `RolePlaces` views among them asking for activity: the only ones a line's row facts reach. */
	readonly #rolePlacesActive = new Set<RolePlacesView>();
	readonly #rolePlacesOf = new Map<PartyKey, Set<RolePlacesView>>();
	readonly #rolePlacesAt = new Map<WorkspaceId, Set<RolePlacesView>>();
	readonly #rolePlacesBelow = new FiledBelow();
	readonly #rolePlacesFiled = new Map<RolePlacesView, readonly WorkspaceId[]>();
	/**
	 * The held `TargetNames` sides (`target-names-view.ts`): by their asker's party key (what a role row of theirs
	 * reaches), by the things they ask about (a rename, a move), by their anchors (the workspaces they ask about, the
	 * places of the things they do: what a line's change at, above or below them reaches), the anchors filed below their
	 * ancestors, and each one's anchors with the ids anchored there.
	 */
	readonly #targetNames = new Set<AnyTargetNamesView>();
	readonly #targetNamesOf = new Map<PartyKey, Set<AnyTargetNamesView>>();
	readonly #targetThings = new Map<ThingId, Set<AnyTargetNamesView>>();
	readonly #targetNamesAt = new Map<WorkspaceId, Set<AnyTargetNamesView>>();
	readonly #targetNamesBelow = new FiledBelow();
	readonly #targetAnchors = new Map<AnyTargetNamesView, ReadonlyMap<WorkspaceId, readonly RowKey[]>>();
	/** The computed lists showing each party (by its key), and the keys each shows: a label routed by key. */
	readonly #showing = new Map<PartyKey, Set<AskedSource>>();
	readonly #shown = new Map<AskedSource, Set<PartyKey>>();
	/**
	 * The agent keys each computed list shows (a subset of `#shown`): a session's agent is named only for a reader
	 * present in that session, so a commit that changes presence anywhere re-rows each list's shown agents (keyed).
	 */
	readonly #agentsShown = new Map<AskedSource, Set<PartyKey>>();
	/**
	 * The watched workspaces (a view at them, a group view looking at them, a computed source at them) filed under their
	 * ancestors: what a change at a workspace reaches below it, by key.
	 */
	readonly #watchedBelow = new FiledBelow();
	/** The open views (`world-views.ts`), kept current by every commit. */
	readonly views: Views;
	/** The access rules over the caches as adopted, with the memos (`access-rules.ts`). */
	readonly rules: AccessRules;
	/** The policy installed now (`policyChanged`, `kindsChanged`). */
	#policy: PolicyNow;
	readonly #installedPolicy: () => PolicyNow;
	/** The `ThingBlocks` watchers, by their thing. */
	readonly #judged = new Map<ThingId, Set<JudgedWatch>>();
	/** Pi's id, once read (`pi`). */
	#pi: WorkspaceId | undefined;
	#closed = false;

	/** The World over caches `c`, reading what `sources` give, its own work under `context` (the store attempt's). */
	constructor(
		c: Caches,
		{
			kinds,
			policy,
			catalog,
			marks,
			summaries,
			selections,
			verifiedGroupSource,
			archived,
			clock,
			machineOwner,
		}: WorldSources,
		context: Context,
	) {
		this.c = c;
		this.#installedPolicy = policy;
		this.#policy = policy();
		this.#readArchived = archived;
		this.#kinds = kinds;
		this.#makeCatalog = catalog;
		this.#selections = selections;
		this.#verifiedGroupSource = verifiedGroupSource;
		this.#context = context;
		this.#pulses = new Pulses((workspace) => this.#pathOf(workspace), context);
		this.#clock = clock;
		this.#machineOwner = machineOwner;
		this.#linkExpiries = new Expiries(
			clock,
			(due) => {
				for (const { owner } of due) this.#askList(owner);
			},
			(error) => reportError("things: an invite links list failed", error, context),
		);
		this.rules = new AccessRules({
			reads: c,
			kinds,
			policy: () => this.#policy,
			catalog: () => this.#catalogNow(),
			accessOf: (workspace) => this.#accessOf(workspace),
			memo: this.#roleMemo,
			context,
		});
		this.#paths = new PresencePaths(this.rules, c, this.#watches, context);
		this.#infos = new LineInfos(c, summaries, context);
		this.views = new Views(
			c,
			{
				c,
				seesLine: (state, line) => this.#seesLine(state, line),
				ownerSeesThing: (state, row, workspace) => this.#ownerSeesThing(state, row, workspace),
				kindsHere: (state, line) => this.#kindsHere(state, line),
				summaries,
				clock,
				// Only a registered leaf kind is a leaf: a workspace of a kind no plugin registers shows what is in it.
				isLeaf: (kind) => this.#catalogNow().workspaceKind(kind)?.leaf === true,
				holdsWorkspaces: (kind) => this.#catalogNow().workspaceKind(kind)?.leaf === false,
				kindsOf: (rows) => this.#kindsOf(rows),
				selects: (rows, kind) => selectsKind(rows, kind, this.#kinds(), this.#catalogNow()),
				marks,
				isOwner: (person) => this.c.persons.get({ person })?.owner === 1,
				holdPaths: (viewer) => this.#paths.hold(viewer),
				partiesOf: (person) => [partyKey({ kind: "person", person }), ...personOf(this.c, person).groups],
				viewerHeld: (viewer) => {
					if (viewer.kind !== "server") this.#hold(viewerMemoKey(viewer));
				},
				viewerReleased: (viewer) => {
					if (viewer.kind !== "server") this.#release(viewerMemoKey(viewer));
				},
			},
			context,
		);
	}

	/**
	 * Whether it still follows the store: once its store attempt is ending (its context aborted, a reload) or ended,
	 * nothing attaches to it any more; a watcher waits for the next attempt's World instead.
	 */
	get open(): boolean {
		return !this.#closed && this.#context.abortSignal?.aborted !== true;
	}

	/**
	 * Attaches `observer` to what workspace `at` (`""`: Pi) gives `caller`: answers the answers now, and tells the
	 * observer each changed value from then on, until `detach`. `undefined` once it closed.
	 */
	async attach(at: WorkspaceId, caller: Asker, observer: FollowObserver<unknown>): Promise<Attachment | undefined> {
		if (!this.open) return undefined;
		const workspace = this.#resolved(at);
		const view: View = { workspace, caller, observer, last: NO_ANSWERS, makes: undefined, parties: [] };
		this.#views.add(view);
		if (caller.kind !== "new-agents") this.#hold(callerKeyOf(caller));
		if (!this.#watched(workspace)) this.#fileWatched(workspace);
		addTo(this.#viewsAt, workspace, view);
		if (caller.kind === "person") addTo(this.#viewsOf, caller.person, view);
		view.last = this.#answers(view);
		this.#context.telemetry.metrics?.counter(WORLD_ATTACHES).add(1);
		return { value: view.last, detach: () => this.#detach(view) };
	}

	/**
	 * The kinds changed (a plugin loaded, reloaded or removed), the store's snapshot of them installed with the policy
	 * over them (a new registration's lock gated already): every memo is dropped, every view and list asked (the kinds'
	 * rung tables read anew), every Selection's view resolved again.
	 */
	kindsChanged(): void {
		this.#policy = this.#installedPolicy();
		this.#catalog = undefined;
		this.#accessAnew();
		this.#rolePlacesRecataloged();
		this.#pulses.askAll();
		this.views.redeclared();
	}

	/** Every memo of what workspaces have available dropped; every view, group view and list asked anew. */
	#accessAnew(): void {
		this.#memos.clear();
		this.#memoKids.clear();
		for (const view of this.#views) this.#ask(view);
		for (const view of this.#groupViews) this.#askGroup(view, true);
		for (const list of this.#lists) this.#askList(list);
		for (const view of this.#targetNames) this.#askTargetWhole(view);
	}

	/** A roster source changed: only the people pickers offer synced groups. */
	groupSourcesChanged(): void {
		for (const [list, purpose] of this.#pickers) if (purpose === "people") this.#askList(list);
	}

	/**
	 * The summaries in use of `kinds` changed (judged at a registry change or before a write that publishes the first
	 * summary of a new form): the followers of their workspaces' row facts told them anew, migrated.
	 */
	summariesChanged(kinds: readonly KindName[]): void {
		this.#infos.resummarized(kinds);
	}

	/**
	 * The registered workspace kinds changed (and with them the summaries of `summaries`, the kinds whose summary in use
	 * changed): the make catalog is built again; only when what `makes` and a view's selection read of it
	 * differs (field by field) does it replace the one in use, every view asked and every Selection's view resolved
	 * again with it; else only the views selecting one of `summaries` are.
	 */
	catalogChanged(summaries: readonly KindName[]): void {
		const next = this.#makeCatalog();
		if (this.#catalog !== undefined && sameCatalog(this.#catalog, next)) {
			this.views.redeclaredFor(summaries);
			return;
		}
		this.#catalog = next;
		for (const view of this.#views) this.#ask(view);
		for (const list of this.#lists) this.#askList(list);
		this.#rolePlacesRecataloged();
		this.#pulses.askAll();
		this.views.redeclared();
	}

	/**
	 * A new policy installed (`policy-store.ts`): the rows of the kinds and the things `change` names judged again by key
	 * (their answers where they are available, their list rows, their `ThingBlocks`), and the catalog built again when
	 * a make refusal changed. Nothing else is asked unless a kind entered or left the locked set (`change.access`): what a
	 * workspace has available depends on the policy only through a locked kind's seed, which comes down everywhere.
	 */
	policyChanged(next: PolicyNow, change: PolicyChange): void {
		this.#policy = next;
		if (this.#closed) return;
		// Every memo at and below Pi may hold the seed hidden or shown.
		if (change.access.size > 0) this.#accessAnew();
		const pending = emptyPending();
		for (const kind of change.kinds)
			for (const row of this.c.things.index("byKind").get(kind).values()) pending.judged.add(row.thing);
		for (const thing of change.things) pending.judged.add(thing);
		// The catalog first: a view re-answered for its things takes its own answer (its `makes`) in the same copy.
		const own = change.catalog ? this.#policyRecataloged() : "kept";
		const reanswered = this.#rejudge(pending, NO_VIEWS, own);
		if (own === "again")
			for (const view of this.#views) if (!reanswered.has(view)) this.#reanswer(view, NO_THINGS, own);
		if (this.#lists.size > 0) this.#askLists(pending, NO_WORKSPACES);
		if (pending.judged.size > 0) {
			this.#pulses.askAll();
			this.views.judged(pending.judged);
		}
	}

	/**
	 * A make refusal of device policy changed: the catalog built again. Where only refusals differ, the `RolePlaces`
	 * views asking for a kind whose refusal changed are built again and every view's own answer (its `makes`) is to be
	 * asked again (`"again"`), nothing else (no thing's answer, list or Selection reads a refusal); another registration
	 * difference asks every reader (`catalogChanged`).
	 */
	#policyRecataloged(): OwnAnswer {
		const before = this.#catalog;
		// No catalog read since the last registration change: nothing to ask.
		if (before === undefined) return "kept";
		const next = this.#makeCatalog();
		const changed = policyChangesOf(before, next);
		if (changed === undefined) {
			this.catalogChanged([]);
			return "kept";
		}
		if (changed.size === 0) return "kept";
		this.#catalog = next;
		for (const view of this.#rolePlaces) {
			const { makes } = view.source;
			if (makes !== undefined && changed.has(makes)) view.catalogChanged(this.#context);
		}
		return "again";
	}

	/**
	 * Attaches `observer` to thing `thing`'s judgement as a thing of kind `kind` (`ThingBlocks`): its value now, and each
	 * change from then on until `detach`; `undefined` once closed.
	 */
	judged(thing: ThingId, kind: KindName, observer: FollowObserver<unknown>): FollowAttachment<Judged> | undefined {
		if (!this.open) return undefined;
		const watch: JudgedWatch = { thing, kind, observer, last: this.#judge(thing, kind) };
		addTo(this.#judged, thing, watch);
		this.#context.telemetry.metrics?.counter(WORLD_ATTACHES).add(1);
		return { value: watch.last, detach: () => removeFrom(this.#judged, thing, watch) };
	}

	/**
	 * Thing `thing`'s judgement as a thing of kind `kind` now: `gone` without a live row of that kind (whatever the
	 * policy), else its block and, when set, what it runs.
	 */
	#judge(thing: ThingId, kind: KindName): Judged {
		const row = this.c.things.get({ thing });
		if (row === undefined || row.kind !== kind) return GONE_JUDGED;
		return { block: this.rules.blocked(row) ?? null, runs: judgedOf(row).runs ?? null };
	}

	/**
	 * The things `pending` judges again, by key: each `ThingBlocks` watcher of them told a changed judgement; each `Gives`
	 * view at or below their place (but those in `asked`, answered whole already) re-answered for them, its own answer
	 * too when `own` says so. Answers the views re-answered.
	 */
	#rejudge(pending: Pending, asked: ReadonlySet<View>, own: OwnAnswer): ReadonlyMap<View, readonly ThingId[]> {
		for (const thing of pending.judged) for (const watch of this.#judged.get(thing) ?? []) this.#tellJudged(watch);
		for (const thing of pending.blocks) for (const watch of this.#judged.get(thing) ?? []) this.#tellJudged(watch);
		if (pending.judged.size === 0) return NO_ROUTES;
		let routed = 0;
		const views = this.#routed(pending.judged, asked, ANY_VIEW);
		for (const [view, things] of views) {
			routed += things.length;
			this.#reanswer(view, things, own);
		}
		this.#context.telemetry.metrics?.counter(WORLD_REJUDGE_ROUTED).add(routed);
		return views;
	}

	/**
	 * Each of `things` routed by the workspace it lives in to the views at and below it, but those in `asked` (answered
	 * whole already) and those `wants` turns down: per view, its things in order.
	 */
	#routed(
		things: ReadonlySet<ThingId>,
		asked: ReadonlySet<View>,
		wants: (view: View, thing: ThingId) => boolean,
	): Map<View, ThingId[]> {
		const routed = new Map<View, ThingId[]>();
		for (const thing of things) {
			const place = this.c.places.get({ thing });
			if (place === undefined) continue;
			for (const at of this.#watchedUnder(new Set([place.workspace]))) {
				for (const view of this.#viewsAt.get(at) ?? []) {
					if (asked.has(view) || !wants(view, thing)) continue;
					const list = routed.get(view);
					if (list === undefined) routed.set(view, [thing]);
					else if (list.at(-1) !== thing) list.push(thing);
				}
			}
		}
		return routed;
	}

	/** Tells `watch` its thing's judgement when it changed (field by field). */
	#tellJudged(watch: JudgedWatch): void {
		const now = this.#judge(watch.thing, watch.kind);
		if (sameJudged(watch.last, now)) return;
		watch.last = now;
		try {
			watch.observer.advance({ kind: "value", value: now, ops: [["r", now]], retired: false }, this.#context);
		} catch (error) {
			reportError("things: a watcher of the World failed", error, this.#context);
		}
	}

	/**
	 * `view`'s answers with each of `things` answered anew, and its own (the workspace's, with its `makes`) when `own`
	 * says so: one copy of its answers, told when one changed.
	 */
	#reanswer(view: View, things: readonly ThingId[], own: OwnAnswer): void {
		if (!this.#views.has(view)) return;
		const access = this.#accessOf(view.workspace);
		const before = view.last;
		// Only the things' answers read how far above each ancestor is: none to answer, no walk up to Pi.
		const depths = things.length === 0 ? NO_DEPTHS : this.rules.depths(view.workspace);
		const who = view.caller.kind === "new-agents" ? undefined : this.rules.who(view.caller);
		const kinds = this.#kinds();
		let after: Record<string, Answer> | undefined;
		for (const thing of things) {
			const given = access.things.get(thing);
			let answer: Answer | undefined;
			if (given !== undefined) {
				answer =
					who === undefined
						? this.#newAgentsAnswer(view.workspace, thing, given, depths, kinds)
						: this.rules.thingAnswer(view.workspace, thing, given, depths, who);
			}
			const was = before[thing];
			if (answer === undefined ? was === undefined : sameAnswer(was, answer)) continue;
			after ??= { ...before };
			if (answer === undefined) delete after[thing];
			else after[thing] = answer;
		}
		const ownKey = own === "again" && who !== undefined ? access.own : undefined;
		if (ownKey !== undefined) {
			const answer = this.rules.ownAnswer(view.workspace, ownKey, who!, view);
			const was = before[ownKey];
			if (answer === undefined ? was !== undefined : !sameAnswer(was, answer)) {
				after ??= { ...before };
				if (answer === undefined) delete after[ownKey];
				else after[ownKey] = answer;
			}
		}
		if (after === undefined) return;
		this.#context.telemetry.metrics?.counter(WORLD_REJUDGED).add(1);
		this.#tell(view, after);
	}

	/** The `RolePlaces` views the catalog decides, built again over the catalog in use now (their roots stay). */
	#rolePlacesRecataloged(): void {
		for (const view of this.#rolePlaces) view.catalogChanged(this.#context);
	}

	/**
	 * Attaches one screen's `observer` to the Selection `source` names, as its viewer sees it under its workspace (`""`:
	 * Pi; the view of the same key shared, else opened: `Views.attach`); `undefined` once closed.
	 */
	async attachView(source: ViewSource, observer: OrderedValueObserver<Ref>): Promise<ViewHold | undefined> {
		if (!this.open) return undefined;
		const registered = this.#selections().get(source.selection)?.value.spec;
		const frame = { viewer: source.viewer, under: this.#resolved(source.workspace) };
		return this.views.attach(source.selection, registered, frame, observer, this.#context);
	}

	/**
	 * Attaches a `Workspace` hold's `observer` to the children of `source`'s workspace (`""`: Pi; `Workspace.children`):
	 * those its viewer is present in, and those leading toward where they are present (inert), every workspace kind, by
	 * key; a view the World builds itself, shared by equal sources.
	 */
	async attachChildren(source: ChildrenSource, observer: OrderedValueObserver<Ref>): Promise<ViewHold | undefined> {
		if (!this.open) return undefined;
		const frame = { viewer: source.viewer, under: this.#resolved(source.workspace) };
		return this.views.attachBuilt(CHILDREN_VIEW, CHILDREN, frame, observer, this.#context);
	}

	/**
	 * Attaches `observer` to whether `workspace` (`""`: Pi) is on a path to where `asker` is present (`Workspace`'s
	 * inert admission, `presence-paths.ts`): answers it now, and tells each change in the commit that made it;
	 * `undefined` once closed.
	 */
	async attachOnPath(
		workspace: WorkspaceId,
		asker: PathAsker,
		observer: FollowObserver<unknown>,
	): Promise<FollowAttachment<boolean> | undefined> {
		if (!this.open) return undefined;
		const key = callerKeyOf(asker);
		this.#hold(key);
		const held = this.#paths.attach(this.#resolved(workspace), asker, observer);
		return {
			value: held.value,
			detach: () => {
				held.detach();
				this.#release(key);
			},
		};
	}

	/**
	 * Attaches `observer` to workspace `workspace`'s (`""`: Pi) line as `Workspace.info` shows it (`line-infos.ts`):
	 * answers it now (`null`: no such live workspace), and tells each change in the commit that made it; `undefined`
	 * once closed.
	 */
	async attachLine(
		workspace: WorkspaceId,
		observer: FollowObserver<unknown>,
	): Promise<FollowAttachment<LineInfo | null> | undefined> {
		if (!this.open) return undefined;
		return this.#infos.attachInfo(this.#resolved(workspace), observer);
	}

	/**
	 * Attaches `observer` to workspace `workspace`'s (`""`: Pi) row facts as `Workspace.activity` shows them
	 * (`line-infos.ts`): answers them now (`null`: no such live workspace), and tells each change in the commit that made
	 * it; `undefined` once closed.
	 */
	async attachActivity(
		workspace: WorkspaceId,
		observer: FollowObserver<unknown>,
	): Promise<FollowAttachment<WorkspaceActivity | null> | undefined> {
		if (!this.open) return undefined;
		return this.#infos.attachActivity(this.#resolved(workspace), observer);
	}

	/**
	 * Attaches `observer` to the pulse of workspace kind `kind`'s lines (`HasWorkspaceOfKind`, `pulses.ts`); `undefined`
	 * once closed.
	 */
	async attachKindPulse(
		kind: KindName,
		observer: FollowObserver<unknown>,
	): Promise<FollowAttachment<number> | undefined> {
		if (!this.open) return undefined;
		return this.#pulses.attachKind(kind, observer);
	}

	/** Attaches `observer` to the pulse of move `source` (`MovePreview`, `pulses.ts`); `undefined` once closed. */
	async attachMovePulse(
		source: MovePulseSource,
		observer: FollowObserver<unknown>,
	): Promise<FollowAttachment<number> | undefined> {
		if (!this.open) return undefined;
		return this.#pulses.attachMove(source, observer);
	}

	/**
	 * Attaches `observer` to archive list `source`, or one archived workspace's place (`archived-lists.ts`; `""`: Pi's):
	 * read at the store's turn now, and again after the batch of every commit that reaches it (a `self.tx` can't run
	 * inside a commit's publication, Chord §10), told whole; reads queue on the store's line, so they finish in commit order and the last told is the newest.
	 * Holds its reader's paths to presence while attached (where they are inert). `undefined` once closed.
	 */
	async attachArchived(
		source: ArchivedSource,
		observer: FollowObserver<unknown>,
	): Promise<FollowAttachment<readonly ArchivedRow[]> | undefined> {
		if (!this.open) return undefined;
		const { kind, caller } = source;
		const workspace = kind === "below" ? this.#resolved(source.workspace) : source.workspace;
		const paths = this.#paths.hold(caller);
		const watch: ArchivedWatch = {
			// One archived workspace's place is filed at Pi: an archive-family write anywhere may change it (held for a
			// call, never for long).
			workspace: kind === "below" ? workspace : this.pi,
			person: caller.kind === "person" ? caller.person : undefined,
			parties: partyKeysOf(this.rules.who(caller)),
			depends: new Set(),
			ask: () => this.#askArchived(list),
		};
		const list: ArchivedList = {
			source: { kind, workspace, caller, onPath: paths.has },
			watch,
			observer,
			attached: true,
			queued: false,
		};
		const unwatch = this.#watches.archivedList(watch);
		this.#archived.add(list);
		const detach = () => {
			list.attached = false;
			unwatch();
			paths.release();
			this.#archived.delete(list);
		};
		try {
			return {
				value: sorted(await this.#readArchived(list.source, this.#reading(list)), ArchivedRowOrder),
				detach,
			};
		} catch (error) {
			detach();
			throw error;
		}
	}

	/**
	 * Asks archived list `list` to be read again after the running batch, once while a read asked waits for its turn on
	 * the store's line: that read sees every commit before it, so an archive-family write's commit asking it and the
	 * write's own ask after its commit (`archivedChanged`) read it once. Asked after the read got its turn, it reads
	 * again: never a change missed.
	 */
	#askArchived(list: ArchivedList): void {
		if (list.queued) return;
		list.queued = true;
		queueMicrotask(() => void this.#reread(list));
	}

	/**
	 * What a read of archive list `list` tells as it goes: its turn on the store's line came (what is asked from now on
	 * needs another read), and what it depended on (filed before the next commit can change it).
	 */
	#reading(list: ArchivedList): ArchivedReading {
		return {
			started: () => {
				list.queued = false;
			},
			depends: (depends) => {
				if (list.attached) this.#watches.dependsOn(list.watch, depends);
			},
		};
	}

	/** Reads archived list `list` again and tells its rows whole, unless it was let go of meanwhile. */
	async #reread(list: ArchivedList): Promise<void> {
		if (!list.attached) return;
		this.#context.telemetry.metrics?.counter(WORLD_ARCHIVED).add(1);
		try {
			const rows = sorted(await this.#readArchived(list.source, this.#reading(list)), ArchivedRowOrder);
			// A call of an attachment Chord let go of meanwhile counts nothing (Chord §11).
			list.observer.advance({ kind: "value", value: rows, ops: [["r", rows]], retired: false }, this.#context);
		} catch (error) {
			list.queued = false;
			list.observer.end({ kind: "failed", error });
		}
	}

	/** The registered Selections changed: the views of each name whose spec is another built again with it. */
	selectionsChanged(): void {
		const registered = this.#selections();
		this.views.reregistered((name) => registered.get(name)?.value.spec);
	}

	/**
	 * What the computed lists read (`list-rows.ts`): the access rules with the memos, the caches, the kinds now, and
	 * the counts of a picker's reads (`PICKER_READS`) and an archive list's seeks (`ARCHIVED_SEEKS`).
	 */
	listReads(): ListReads {
		return {
			rules: this.rules,
			c: this.c,
			kinds: this.#kinds,
			pickerRead: this.#pickerRead,
			verifiedGroupSource: this.#verifiedGroupSource,
			archivedSeek: this.#archivedSeek,
			now: () => this.#clock.now(),
			machineOwner: this.#machineOwner,
			pi: () => this.pi,
		};
	}

	/** Counts one seek of an archive list's read (`ARCHIVED_SEEKS`). */
	readonly #archivedSeek = (): void => {
		this.#context.telemetry.metrics?.counter(ARCHIVED_SEEKS).add(1);
	};

	/** Counts one person, group or session line a picker read (`PICKER_READS`). */
	readonly #pickerRead = (): void => {
		this.#context.telemetry.metrics?.counter(PICKER_READS).add(1);
	};

	/** The answer `caller` gets for `thing` in `workspace` now (`undefined`: nothing): not live (`Things.answerOf`). */
	answerNow(workspace: WorkspaceId, thing: ThingOrWorkspaceId, caller: Caller): Answer | undefined {
		return this.rules.answer(workspace, thing, caller);
	}

	/** Why `caller` may not make kind `kind` in `workspace` now (`AccessRules.makeRefusal`; not live). */
	makeRefusalNow(workspace: WorkspaceId, caller: Caller, kind: KindName): MakeRefusal | undefined {
		return this.rules.makeRefusal(workspace, this.rules.who(caller), kind);
	}

	/**
	 * Attaches `observer` to what `caller` may do with group `group` (`GroupAccess`): answers it now, and tells each
	 * change from then on until `detach`; `undefined` once closed.
	 */
	async attachGroup(
		group: GroupId,
		caller: Caller,
		observer: FollowObserver<unknown>,
	): Promise<GroupAttachment | undefined> {
		if (!this.open) return undefined;
		const view: GroupView = {
			group,
			caller,
			observer,
			looked: NO_WORKSPACES,
			keys: NO_KEYS,
			meetings: NO_WORKSPACES,
			last: "none",
		};
		this.#hold(callerKeyOf(caller));
		this.#groupAccess(view, this.rules.who(caller));
		this.#groupViews.add(view);
		this.#indexGroupView(view);
		this.#context.telemetry.metrics?.counter(WORLD_ATTACHES).add(1);
		return { value: view.last, detach: () => this.#detachGroup(view) };
	}

	/**
	 * What is held: the memoized workspaces, the views of both kinds and the computed lists attached, the watched
	 * workspaces, the askers whose paths to presence are kept, the things whose place values are attached.
	 */
	held(): {
		readonly memos: number;
		readonly roles: number;
		readonly views: number;
		readonly watched: number;
		readonly paths: number;
		readonly placed: number;
	} {
		let roles = 0;
		for (const { at } of this.#roles.values()) roles += at.size;
		return {
			memos: this.#memos.size,
			roles,
			views:
				this.#views.size +
				this.#groupViews.size +
				this.#lists.size +
				this.#rolePlaces.size +
				this.#targetNames.size,
			watched: this.#watchedBelow.size + this.#rolePlacesBelow.size + this.#targetNamesBelow.size,
			paths: this.#paths.size,
			placed: this.#placed.size,
		};
	}

	/**
	 * The store object ended: no later commit reaches this World, so every observer is ended `failed` (its `Gives`
	 * attaches again to the World of the store's next attempt) and nothing more is attached.
	 */
	close(): void {
		this.#closed = true;
		const error = new ChordError({ code: "unavailable", message: "things: the World closed" });
		const observers = [...this.#views, ...this.#groupViews].map(({ observer }) => observer);
		for (const watches of this.#judged.values()) for (const { observer } of watches) observers.push(observer);
		this.#judged.clear();
		const lists = [...this.#lists];
		this.#lists.clear();
		this.#pickers.clear();
		this.#newestFirst.clear();
		this.#links.clear();
		this.#linkPeople.clear();
		this.#previews.clear();
		this.#docks.clear();
		this.#dockOf.clear();
		this.#thingShares.clear();
		this.#everywhere.clear();
		this.#linkExpiries.close();
		this.#listsAt.clear();
		this.#listsOf.clear();
		this.#placed.clear();
		const rolePlaces = [...this.#rolePlaces];
		this.#rolePlaces.clear();
		this.#rolePlacesActive.clear();
		this.#rolePlacesOf.clear();
		this.#rolePlacesAt.clear();
		this.#rolePlacesBelow.clear();
		this.#rolePlacesFiled.clear();
		const targetNames = [...this.#targetNames];
		this.#targetNames.clear();
		this.#targetNamesOf.clear();
		this.#targetThings.clear();
		this.#targetNamesAt.clear();
		this.#targetNamesBelow.clear();
		this.#targetAnchors.clear();
		this.#showing.clear();
		this.#shown.clear();
		this.#agentsShown.clear();
		this.#views.clear();
		this.#viewsAt.clear();
		this.#viewsOf.clear();
		this.#groupViews.clear();
		this.#groupViewsAt.clear();
		this.#groupViewsOf.clear();
		this.#viewsByParty.clear();
		this.#watchedBelow.clear();
		this.#memos.clear();
		this.#memoKids.clear();
		this.#dropAllRoles();
		for (const observer of observers) observer.end({ kind: "failed", error });
		for (const list of lists) list.end(error);
		this.#pulses.close(error);
		for (const view of rolePlaces) view.rows.end(error);
		for (const view of targetNames) view.rows.end(error);
		this.#paths.close(error);
		this.#infos.close(error);
		for (const list of [...this.#archived]) list.observer.end({ kind: "failed", error });
		this.#archived.clear();
		this.views.closeAll(error);
	}

	/**
	 * Follows adopted commit `commit` (the store's `self.subscribeCommit`: once per commit, with every cache it
	 * changed, inside the commit's publication, before its transaction resolves): drops the memos its rows invalidate,
	 * asks the `Gives` and group views they reach (each told only a changed value) and settles the views, so
	 * every frame it causes is the commit's. Timed as the World's own work (`WORLD_APPLY`).
	 */
	apply(commit: CommitChanges): void {
		if (this.#closed) return;
		const started = performance.now();
		const { c } = this;
		const pending = emptyPending();
		const lines = commit.changes(c.workspaces);
		this.#infos.apply(lines);
		for (const { before, after } of lines) {
			this.#line(pending, before, after);
			const session = sessionOf((after ?? before)!.workspace);
			// A session's agent is labelled by its session's name; one made, gone or back may be a row anywhere.
			if (before === undefined || after === undefined) pending.sessions.add(session);
			else {
				if (before.name !== after.name) {
					pending.labels.add(partyKey({ kind: "agent", session }));
					pending.docksAll = true;
				}
				if (before.touchedAt !== after.touchedAt) pending.active.add(partyKey({ kind: "agent", session }));
			}
		}
		const things = commit.changes(c.things);
		for (const { before, after } of things) {
			if (before === undefined || after === undefined) {
				pending.blocks.add((after ?? before)!.thing);
				continue;
			}
			if (judgesOtherwise(before, after)) pending.judged.add(after.thing);
			// A thing's name is the one fact an answer carries that no access row does.
			if (before.name !== after.name) pending.renamed.add(after.thing);
			if (showsOtherwise(before, after)) pending.shown.add(after.thing);
		}
		const places = commit.changes(c.places);
		// A role row decides its party's role at its place and below (or on its thing): where it is present, which its
		// group views and the lists follow; so does an elevation (an Admin row at its place, target §11). A thing's
		// switch decides where it comes down, nobody's presence.
		// Only an elevation granted or gone changes a rung (a second grant replacing one changes its end alone).
		const elevationChanges = commit.changes(c.elevations);
		const elevations = elevationChanges.filter(({ before, after }) => before === undefined || after === undefined);
		for (const { before, after } of elevationChanges) {
			const { party, partyKey: key } = (after ?? before)!;
			if (party.kind === "agent") pending.elevatedSessions.add(party.session);
			if (before !== undefined && after !== undefined) pending.renewedParties.add(key);
		}
		const roles: readonly CachedChange<PartyRowLine>[] =
			elevations.length === 0 ? commit.changes(c.roles) : [...commit.changes(c.roles), ...elevations];
		const switches = commit.changes(c.switches);
		for (const { before, after } of roles) this.#roleRow(pending, (after ?? before)!);
		for (const changes of [places, switches]) this.#rows(pending, changes);
		this.#movePlaced(places);
		for (const { before, after } of commit.changes(c.invites)) pending.invites.add((after ?? before)!.workspace);
		const groups = commit.changes(c.groups);
		// A group made or gone; its members' own rows tell their persons. A renamed one is only a label (its manager
		// never changes), patched by key where shown: it decides nobody's access.
		for (const { before, after } of groups) {
			const key = partyKey({ kind: "group", group: (after ?? before)!.group });
			pending.labels.add(key);
			if (before !== undefined && after !== undefined) continue;
			pending.parties.add(key);
			pending.presence = true;
		}
		const persons = commit.changes(c.persons);
		const groupMembers = commit.changes(c.groupMembers);
		for (const { before, after } of persons) {
			const { person } = (after ?? before)!;
			const key = partyKey({ kind: "person", person });
			pending.labels.add(key);
			// A person renamed or removed: a dock names its givers (a removed one by none).
			if (before !== undefined && before.name !== after?.name) pending.docksAll = true;
			if ((before?.owner === 1) !== (after?.owner === 1)) pending.owners.add(key);
			// A name decides nobody's access: a renamed person is only a label, patched by key where shown.
			if (before !== undefined && after !== undefined && before.owner === after.owner) continue;
			this.#personChanged(pending, person);
		}
		if (groupMembers.length > 0) pending.presence = true;
		for (const { before, after } of groupMembers) {
			const { person } = (after ?? before)!;
			this.#personChanged(pending, person);
			pending.labels.add(partyKey({ kind: "person", person }));
		}
		this.#askGives(pending);
		if (!this.#pulses.empty) {
			const anywhere =
				pending.presence || pending.labels.size > 0 || pending.renamed.size > 0 || pending.judged.size > 0;
			this.#pulses.apply({ lines, places, anywhere, workspaces: pending.workspaces, invites: pending.invites });
		}
		this.#askRolePlaces(lines, pending);
		if (!this.#watches.empty) this.#askWatched(lines, roles, places, pending);
		this.#askTargetNames({ lines, roles, places, things, switches }, pending);
		const marks = commit.changes(c.marks);
		this.views.apply({
			lines,
			things,
			places,
			roles,
			marks,
			groups,
			persons: pending.persons,
			judged: pending.judged,
		});
		// The ticks recorded for a kind no plugin registers now (its record's commit landing after its plugin went):
		// what its things are answered by changed, as a kinds change does.
		const kinds = this.#kinds();
		if (
			commit.changes(c.forms).some(({ after }) => after?.ticks !== undefined && kinds.info(after.kind) === undefined)
		)
			this.kindsChanged();
		this.#context.telemetry.metrics?.histogram(WORLD_APPLY).record(performance.now() - started);
	}

	/** `apply`'s part for the paths to presence and the archive lists (`list-watches.ts`). */
	#askWatched(
		lines: readonly CachedChange<WorkspaceLine>[],
		roles: readonly CachedChange<PartyRowLine>[],
		places: readonly CachedChange<PlaceLine>[],
		pending: Pending,
	): void {
		const parties = new Set<PartyKey>();
		const rows: { party: PartyKey; place: WorkspaceId | undefined }[] = [...pending.roles];
		for (const { party } of pending.roles) parties.add(party);
		// A role row whose place is gone in this commit (its thing removed, its workspace archived): its party's paths and
		// archive lists asked all the same (`#roleRow` filed the others).
		for (const { before, after } of roles) {
			const { partyKey: party, at } = (after ?? before)!;
			parties.add(party);
			if (
				this.c.workspaces.get({ workspace: asWorkspace(at) }) === undefined &&
				this.c.places.get({ thing: asThing(at) }) === undefined
			)
				rows.push({ party, place: undefined });
		}
		const things = new Set<ThingId>();
		// A thing moved: the paths of the parties with a row on it lead to its new place.
		for (const { before, after } of places) {
			if (before?.workspace !== after?.workspace) things.add((after ?? before)!.thing);
			if (before === undefined || after === undefined || before.workspace === after.workspace) continue;
			for (const { partyKey: party } of this.c.roles.index("here").get(after.thing).values()) {
				parties.add(party);
				rows.push({ party, place: before.workspace }, { party, place: after.workspace });
			}
		}
		this.#watches.apply(
			{ parties, rows, persons: pending.persons, lines, things },
			(person) => this.#partiesOf(person),
			(workspace) => this.#pathOf(workspace),
		);
	}

	/** Workspace `workspace` and those above it, live (the line cache's parents). */
	*#pathOf(workspace: WorkspaceId): Generator<WorkspaceId> {
		for (let at = workspace; at !== NO_PARENT; at = this.c.workspaces.get({ workspace: at })?.parent ?? NO_PARENT)
			yield at;
	}

	/**
	 * A restore or the removal of an archived workspace committed (the store's write, after its commit):
	 * the archive lists at and above `under` read again (`list-watches.ts`), once with the commit's own ask of them.
	 */
	archivedChanged(under: ReadonlySet<WorkspaceId>): void {
		if (!this.#closed) this.#watches.archived(under, (workspace) => this.#pathOf(workspace));
	}

	/**
	 * Archived workspaces right below `under` were removed (the store's write, after its commit): the pulses reading them
	 * told (`pulses.ts`), as no cache tells it.
	 */
	archivedRemoved(under: ReadonlySet<WorkspaceId>): void {
		if (!this.#closed) this.#pulses.archivedRemoved(under);
	}

	/**
	 * A removal's sweep cleared archived workspaces below the workspace it removed (its run, at its end): the moves'
	 * pulses told (`pulses.ts`), as no cache tells it.
	 */
	archivedSwept(): void {
		if (!this.#closed) this.#pulses.archivedSwept();
	}

	/** The party keys person `person`'s lists are filed by: their own and their groups'. */
	#partiesOf(person: PersonId): readonly PartyKey[] {
		return partyKeysOf(this.rules.who({ kind: "person", person }));
	}

	/**
	 * `apply`'s part for `Gives` and group views: asks those what the commit changed (`pending`) reaches: the views at
	 * and below a workspace whose access changed, those of a person whose groups changed, and, for each role row
	 * changed, the views of callers counting as its party at and below its place (no one else's rung changed).
	 */
	#askGives(pending: Pending): void {
		for (const workspace of pending.refiled) if (this.#watched(workspace)) this.#fileWatched(workspace);
		const watched = this.#watchedUnder(pending.workspaces);
		const asked = new Set<View>();
		for (const at of watched) for (const view of this.#viewsAt.get(at) ?? []) asked.add(view);
		for (const person of pending.persons) for (const view of this.#viewsOf.get(person) ?? []) asked.add(view);
		// A role row: the views of its party filed at and below its place (a watched line gone is filed under none).
		for (const { party, place } of pending.roles) {
			for (const view of this.#viewsByParty.get(party) ?? []) {
				if (this.#watchedBelow.within(view.workspace, place)) asked.add(view);
			}
		}
		for (const view of asked) this.#ask(view);
		this.#rejudge(pending, asked, "kept");
		if (pending.renamed.size > 0) this.#renamed(pending.renamed, asked);
		if (this.#groupViews.size > 0) this.#askGroups(pending, watched);
		if (this.#lists.size > 0) this.#askLists(pending, watched);
	}

	/**
	 * Asks again the computed lists `pending` reaches: those at a watched workspace a change reached (`watched`), those
	 * of a person it touched, and those reading groups at and below a workspace whose own groups changed (every one for
	 * owners' groups); then patches by key, in those not asked, what only changed what a row shows: a thing whose shown
	 * fields changed in the lists of things at and below the workspace it lives in, a party's label in the lists
	 * showing it, every shown agent in every list after a presence change (whom an agent is named for), a session
	 * made, gone or back in every list of parties (its agent's row may come or go there), and an owner made, gone or
	 * turned in every list of parties (an owner's row is in every people list).
	 */
	#askLists(pending: Pending, watched: ReadonlySet<WorkspaceId>): void {
		const asked = new Set<AskedSource>();
		// A people picker reads presence only, never what a workspace has available (a thing, a switch): it is asked by
		// a presence change alone, below. The invite groups' one reads the manager check at and above its workspace too.
		// A role row (also one on a thing) changes its party's role at and below its place: it asks the lists there whose
		// reader counts as that party (what they see of things, `#readersIn`) and those showing parties or links (whose
		// rows it may be); no other reader's list. It changes presence too, so the pickers come below.
		for (const at of watched)
			for (const list of this.#listsAt.get(at) ?? []) {
				const purpose = this.#pickers.get(list);
				if (purpose !== "people" && purpose !== "agents") asked.add(list);
			}
		for (const { party, place } of pending.roles) {
			const readers = this.#readersIn(this.#listsOf, party);
			for (const at of this.#watchedUnder(new Set([place]))) {
				for (const list of this.#listsAt.get(at) ?? []) {
					if (this.#pickers.has(list)) continue;
					if (list.shows === "parties" || this.#showsLinks(list) || readers.has(list)) asked.add(list);
				}
			}
		}
		for (const person of pending.persons)
			for (const list of this.#listsOf.get(partyKey({ kind: "person", person })) ?? []) asked.add(list);
		// A picker offers what is present anywhere the caller is present, or the groups made: any presence change asks
		// it again (a few hundred person and group lines, keyed checks; pickers are open only while someone picks).
		if (pending.presence) for (const list of this.#pickers.keys()) asked.add(list);
		// A preview walks role rows and groups on its workspace's path, and the rows of a group anywhere: any presence
		// change; some show names (Private's parties): any name changed; and what a thing gives depends on its
		// judgement: any thing judged again.
		if (pending.presence || pending.labels.size > 0 || pending.renamed.size > 0 || pending.judged.size > 0)
			for (const list of this.#previews) asked.add(list);
		this.#askDocks(pending, asked);
		// A thing's Share list shows its people only while it gives them something: asked whole when it is judged again.
		for (const thing of pending.judged) for (const list of this.#thingShares.get(thing) ?? []) asked.add(list);
		// An invite links list shows names (the inviter's, its people's, its group's, its thing's): any name changed.
		if (pending.labels.size > 0 || pending.renamed.size > 0) {
			for (const list of this.#links) asked.add(list);
			for (const list of this.#linkPeople.keys()) asked.add(list);
		}
		for (const at of pending.invites)
			for (const list of this.#listsAt.get(at) ?? []) if (this.#showsLinks(list)) asked.add(list);
		// A role row of a person a links list shows, wherever it is (also one leaving with its place, archived or cut, which
		// `pending.roles` doesn't name): whether a revoke would remove them may have changed.
		for (const party of pending.parties)
			for (const list of this.#showing.get(party) ?? []) if (this.#showsLinks(list)) asked.add(list);
		// The Pi-wide lists: anything they show may have changed anywhere.
		if (
			pending.invites.size > 0 ||
			pending.roles.length > 0 ||
			pending.presence ||
			pending.labels.size > 0 ||
			pending.renamed.size > 0 ||
			pending.workspaces.size > 0
		)
			for (const list of this.#everywhere) asked.add(list);
		for (const list of asked) this.#askList(list);
		const patches = new Map<AskedSource, Set<RowKey>>();
		const patch = (list: AskedSource, shows: Shows, key: RowKey) => {
			if (list.shows !== shows || asked.has(list) || !list.patches(key)) return;
			const keys = patches.get(list);
			if (keys === undefined) patches.set(list, new Set([key]));
			else keys.add(key);
		};
		const patchThing = (thing: ThingId) => {
			const place = this.c.places.get({ thing });
			if (place === undefined) return;
			for (const at of this.#watchedUnder(new Set([place.workspace]))) {
				for (const list of this.#listsAt.get(at) ?? []) patch(list, "things", thing);
			}
		};
		for (const thing of pending.shown) patchThing(thing);
		for (const thing of pending.judged) patchThing(thing);
		// A label changed: the rows showing it, by key (a party's own row, and the rows it set: Share's "set by"); a list
		// not patched by key (the invite links) is asked again whole.
		const relabelled = new Set<AskedSource>();
		const label = (list: AskedSource, key: PartyKey) => {
			if (list.shows === undefined) relabelled.add(list);
			else for (const row of list.rowsNaming(key)) patch(list, "parties", row);
		};
		for (const key of pending.labels) for (const list of this.#showing.get(key) ?? []) label(list, key);
		// An elevation renewed: its party's rows show its end and giver (Share's, Locate's people row), re-rowed by key as a
		// label is; no rung changed, so nothing is asked of the roles.
		for (const key of pending.renewedParties) for (const list of this.#showing.get(key) ?? []) label(list, key);
		// The hidden-names rule reads presence (`presentAt`): any presence change re-rows every shown agent, keyed;
		// correct by construction, no record of which presence a label read.
		if (pending.presence) for (const [list, keys] of this.#agentsShown) for (const key of keys) label(list, key);
		// A session made, gone or back: its agent may be a row of any list of parties (its member rows stood), and the
		// rows its agents set name it.
		for (const session of pending.sessions) {
			const key = partyKey({ kind: "agent", session });
			for (const list of this.#lists) patch(list, "parties", key);
			for (const list of this.#showing.get(key) ?? []) label(list, key);
		}
		// An agents picker newest first orders by a session's activity, which decides nobody's access: a session active
		// patches its agent's row in the ones showing it, its offer as their last computation found it (a rename is a
		// presence change: every picker was asked again above).
		for (const key of pending.active)
			for (const list of this.#showing.get(key) ?? []) if (this.#newestFirst.has(list)) patch(list, "parties", key);
		// An owner made, gone, or a person's owner flag turned: an owner's row is in every people list.
		for (const key of pending.owners) for (const list of this.#lists) patch(list, "parties", key);
		// A person whose groups changed: their rung through a group may have changed in any list of parties, or given
		// them one where they had none (their own row there stood).
		for (const person of pending.persons) {
			const key = partyKey({ kind: "person", person });
			for (const list of this.#lists) patch(list, "parties", key);
		}
		for (const [list, keys] of patches) this.#patchList(list, keys);
		for (const list of relabelled) if (!asked.has(list)) this.#askList(list);
	}

	/**
	 * Adds to `asked` the docks' lists (`SessionElevations`) `pending` may have changed: those of the sessions whose agents'
	 * elevations were granted, renewed or gone; those of the readers whose role rows or groups changed (what they see of
	 * a place, where they may take one back); every one when a place or a person was renamed or a line deciding where
	 * anyone stands changed (rare, `pending.docksAll`). Never for a presence, a membership, a switch or a judgement of
	 * another reader's.
	 */
	#askDocks(pending: Pending, asked: Set<AskedSource>): void {
		if (this.#dockOf.size === 0) return;
		if (pending.docksAll) {
			for (const list of this.#dockOf.keys()) asked.add(list);
			return;
		}
		for (const session of pending.elevatedSessions)
			for (const list of this.#docks.get(session) ?? []) asked.add(list);
		const readers = [
			...pending.parties,
			...[...pending.persons].map((person) => partyKey({ kind: "person", person })),
		];
		for (const party of readers)
			for (const list of this.#readersIn(this.#listsOf, party)) if (this.#dockOf.has(list)) asked.add(list);
	}

	/**
	 * What `byParty` files under the readers who count as party `party`: that person's or session's agents' own, or,
	 * for a group, each member's (index `byGroup`).
	 */
	#readersIn<V>(byParty: ReadonlyMap<PartyKey, ReadonlySet<V>>, party: PartyKey): ReadonlySet<V> {
		const of = partyOf(party);
		if (of.kind !== "group") return byParty.get(party) ?? NO_READERS;
		const readers = new Set<V>();
		for (const { person } of this.c.groupMembers.index("byGroup").get(of.group).values()) {
			for (const each of byParty.get(partyKey({ kind: "person", person })) ?? []) readers.add(each);
		}
		return readers;
	}

	/** Asks `list` again (counted: `WORLD_LISTS`), filing the parties it shows anew. */
	#askList(list: AskedSource): void {
		this.#context.telemetry.metrics?.counter(WORLD_LISTS).add(1);
		list.ask(this.#context);
		this.#show(list);
		this.#expiresNext(list);
	}

	/** Whether `list` shows invite links or a link's people (`#links`, `#linkPeople`): asked again by their changes. */
	#showsLinks(list: AskedSource): boolean {
		return list instanceof RowsSource && (this.#links.has(list) || this.#linkPeople.has(list));
	}

	/**
	 * An invite links list asked again when the earliest of its links expires (none while it has none); a link's people
	 * list when its link does (an expired link has none).
	 */
	#expiresNext(list: AskedSource): void {
		if (!(list instanceof RowsSource)) return;
		const invite = this.#linkPeople.get(list);
		if (invite !== undefined) {
			// Once expired it has nothing more to tell (a link that brought someone is kept for its revoke).
			const link = this.c.invites.get({ invite });
			const open = link !== undefined && link.expiresAt > this.#clock.now();
			this.#linkExpiries.set(list, "next", null, open ? link.expiresAt : undefined);
			return;
		}
		if (!this.#links.has(list)) return;
		let next: number | undefined;
		const now = this.#clock.now();
		// A links list's rows are link rows (`InviteLinks`), the Pi's each with its link (`AllInviteLinks`). Only an
		// expiry still ahead: a link expired already (kept while its people are here) has no expiry left to tell.
		for (const row of list.rows as readonly (LinkRow | PiLinkRow)[]) {
			const { expiresAt } = "link" in row ? row.link : row;
			if (expiresAt > now && (next === undefined || expiresAt < next)) next = expiresAt;
		}
		this.#linkExpiries.set(list, "next", null, next === undefined ? undefined : (next as EpochMs));
	}

	/** Patches `keys` in `list` (counted: `WORLD_PATCHES`), filing anew only whether it shows each of them. */
	#patchList(list: AskedSource, keys: ReadonlySet<RowKey>): void {
		this.#context.telemetry.metrics?.counter(WORLD_PATCHES).add(1);
		const named = list.patch(keys, this.#context);
		// Its holder may have let go of it while told (`detach` inside the observer's call, which forgot what it
		// showed): nothing to file then.
		const shown = this.#shown.get(list);
		if (shown === undefined) return;
		for (const key of named) {
			if (list.showsParty(key)) this.#showsKey(list, shown, key);
			else this.#hidesKey(list, shown, key);
		}
	}

	/**
	 * Files the parties `list` shows now under their keys (`#showing`): what a label's change patches by key. A list
	 * its holder let go of while told (`detach` inside the observer's call) is filed no more.
	 */
	#show(list: AskedSource): void {
		const shown = list.partyKeys();
		if (shown === undefined || !this.#lists.has(list)) return;
		const keys = new Set<PartyKey>(shown);
		const before = this.#shown.get(list) ?? new Set<PartyKey>();
		this.#shown.set(list, before);
		for (const key of [...before]) if (!keys.has(key)) this.#hidesKey(list, before, key);
		for (const key of keys) this.#showsKey(list, before, key);
	}

	/** `list` shows party `key` (kept in `shown`, its keys): filed under it, and among its agents for an agent's. */
	#showsKey(list: AskedSource, shown: Set<PartyKey>, key: PartyKey): void {
		if (shown.has(key)) return;
		shown.add(key);
		addTo(this.#showing, key, list);
		if (partyOf(key).kind === "agent") addTo(this.#agentsShown, list, key);
	}

	/** `list` no longer shows party `key`: unfiled. */
	#hidesKey(list: AskedSource, shown: Set<PartyKey>, key: PartyKey): void {
		if (!shown.delete(key)) return;
		removeFrom(this.#showing, key, list);
		removeFrom(this.#agentsShown, list, key);
	}

	/**
	 * Attaches a computed list's source (`source`: which list, where, for whom) told through `observer`: answers its
	 * rows now, and tells each change from then on until `detach`; `undefined` once it closed. A whole picker's is asked
	 * again by every presence change too (`#pickers`).
	 */
	async attachList(
		source: ComputedSource,
		observer: FollowObserver<unknown>,
	): Promise<FollowAttachment<readonly unknown[]> | undefined> {
		if (!this.open) return undefined;
		const piWide =
			source.list === "allLinks" ||
			source.list === "allGroups" ||
			source.list === "allPeople" ||
			source.list === "personRoles";
		// A Pi-wide list, and a things list of `""` (`PI_WORKSPACE`), are filed at Pi's own id.
		const filed =
			piWide || source.list === "things" ? { ...source, workspace: this.#resolved(source.workspace) } : source;
		const list = this.#fileList(new RowsSource(rowsSpecOf(this.listReads(), filed), observer));
		if (source.list === "picker") this.#pickers.set(list, source.purpose);
		if (source.list === "agents") this.#pickers.set(list, "agents");
		if (source.list === "agents" && newestFirst(source)) this.#newestFirst.add(list);
		if (source.list === "links" || source.list === "allLinks") this.#links.add(list);
		if (source.list === "linkPeople") this.#linkPeople.set(list, source.invite);
		if (source.list === "inviteAgents" || source.list === "privateLeaving") this.#previews.add(list);
		if (source.list === "sessionElevations") {
			addTo(this.#docks, sessionOf(source.workspace), list);
			this.#dockOf.set(list, sessionOf(source.workspace));
		}
		const shared = source.list === "share" && source.thing !== "" ? source.thing : undefined;
		if (shared !== undefined) addTo(this.#thingShares, shared, list);
		if (piWide) this.#everywhere.add(list);
		const rows = list.start();
		this.#show(list);
		this.#expiresNext(list);
		const detach = () => {
			if (shared !== undefined) removeFrom(this.#thingShares, shared, list);
			this.#detachList(list);
		};
		return { value: rows, detach };
	}

	/**
	 * Attaches a keyed value for a caller (`source`: where one target sits, `Locate`; where one thing lives,
	 * `ThingPlace`) told through `observer`: answers it now, and tells it again whenever it changes until `detach`;
	 * `undefined` once it closed.
	 */
	async attachValue(
		source: KeyedSource,
		observer: FollowObserver<unknown>,
	): Promise<FollowAttachment<unknown> | undefined> {
		if (!this.open) return undefined;
		if (source.kind === "place") return this.#attachPlaced(source, observer);
		if (source.kind === "places") return this.#attachPlaces(source, observer);
		if (source.kind === "inherited") return this.#attachInherited(source, observer);
		if (source.kind === "roles") return this.#attachRoles(source, observer);
		if (source.kind === "rolePersons") return this.#attachRolePersons(source, observer);
		const reads = this.listReads();
		const { workspace, asker } = source;
		const spec = {
			// A person's or a group's row names who set it.
			compute: () => locatedOf(reads, source),
			...targetOf(source),
		};
		const value = this.#fileList(new ValueSource({ workspace, asker, ...spec }, observer));
		const answer = value.start();
		this.#show(value);
		return { value: answer, detach: () => this.#detachList(value) };
	}

	/**
	 * Attaches what placing a thing of `source`'s kind at its workspace asks of its asker (`placesOf`, `PlaceNeeds`),
	 * filed at the workspace: asked again as a list there is (the asker's role there, a kinds change).
	 */
	#attachPlaces(
		source: KeyedSource & { readonly kind: "places" },
		observer: FollowObserver<unknown>,
	): FollowAttachment<unknown> {
		const reads = this.listReads();
		const compute = () => placesOf(reads, source);
		const value = this.#fileList(
			new ValueSource({ workspace: source.workspace, asker: source.asker, compute, ...UNKEYED }, observer),
		);
		const answer = value.start();
		return { value: answer, detach: () => this.#detachList(value) };
	}

	/**
	 * Attaches the plugin roles offered at `source`'s workspace (`Workspace.roles`, `AccessRules.rolesAt`), filed there:
	 * asked again by anything available there changing (a watched workspace) and by a kinds change (every list).
	 */
	#attachRoles(
		source: KeyedSource & { readonly kind: "roles" },
		observer: FollowObserver<unknown>,
	): FollowAttachment<unknown> {
		const { rules } = this.listReads();
		const compute = () => ({ value: rules.rolesAt(source.workspace, undefined), named: [] });
		const value = this.#fileList(
			new ValueSource({ workspace: source.workspace, asker: source.asker, compute, ...UNKEYED }, observer),
		);
		const answer = value.start();
		return { value: answer, detach: () => this.#detachList(value) };
	}

	/**
	 * Attaches the persons with a role at a live place at or below the source's workspace (`RolePersons`,
	 * `rolePersons`), filed there and asked again as the Pi-wide lists are (`#everywhere`).
	 */
	#attachRolePersons(
		source: KeyedSource & { readonly kind: "rolePersons" },
		observer: FollowObserver<unknown>,
	): FollowAttachment<unknown> {
		const reads = this.listReads();
		const workspace = this.#resolved(source.workspace);
		const compute = () => ({ value: rolePersons(reads, workspace), named: [] });
		const value = this.#fileList(new ValueSource({ workspace, asker: source.asker, compute, ...UNKEYED }, observer));
		this.#everywhere.add(value);
		const answer = value.start();
		return { value: answer, detach: () => this.#detachList(value) };
	}

	/**
	 * Attaches what a party would have without its own row on a Share list's target (`partyInherited`), filed at its
	 * workspace and asked again as the previews are (`#previews`).
	 */
	#attachInherited(
		source: KeyedSource & { readonly kind: "inherited" },
		observer: FollowObserver<unknown>,
	): FollowAttachment<unknown> {
		const reads = this.listReads();
		const compute = () => partyInherited(reads, source);
		const value = this.#fileList(
			new ValueSource({ workspace: source.workspace, asker: source.asker, compute, ...UNKEYED }, observer),
		);
		this.#previews.add(value);
		const answer = value.start();
		this.#show(value);
		return { value: answer, detach: () => this.#detachList(value) };
	}

	/**
	 * Attaches where `source`'s thing lives for its asker (`placedOf`), filed at its place (Pi while it has none) and
	 * under its thing: asked there as a `Locate` of it is (a role row of the asker's parties at or above it or on the
	 * thing, a line, the asker's groups, the kinds), and filed anew when its place row is made or moved.
	 */
	#attachPlaced(source: PlaceSource, observer: FollowObserver<unknown>): FollowAttachment<unknown> {
		const reads = this.listReads();
		const workspace = this.c.places.get({ thing: source.thing })?.workspace ?? this.pi;
		const spec = { workspace, asker: source.asker, compute: () => placedOf(reads, source), ...UNKEYED };
		const value = this.#fileList(new ValueSource(spec, observer));
		addTo(this.#placed, source.thing, value);
		const answer = value.start();
		return {
			value: answer,
			detach: () => {
				removeFrom(this.#placed, source.thing, value);
				this.#detachList(value);
			},
		};
	}

	/**
	 * The place rows `places` made or moved: the `ThingPlace` values of their things filed at their new place, where
	 * the change asks them (`#rows` marked it changed).
	 */
	#movePlaced(places: readonly CachedChange<PlaceLine>[]): void {
		if (this.#placed.size === 0) return;
		for (const { before, after } of places) {
			if (after === undefined || after.workspace === before?.workspace) continue;
			for (const value of this.#placed.get(after.thing) ?? []) this.#refile(value, after.workspace);
		}
	}

	/** Files computed value `value` at `workspace` instead of where it was (its thing moved), as `#fileList` does. */
	#refile(value: ValueSource, workspace: WorkspaceId): void {
		this.#unfileAt(value, value.spec.workspace);
		value.spec = { ...value.spec, workspace };
		this.#fileAt(value, workspace);
	}

	/** Files `source` at `workspace`, watched from then on. */
	#fileAt(source: AskedSource, workspace: WorkspaceId): void {
		if (!this.#watched(workspace)) this.#fileWatched(workspace);
		addTo(this.#listsAt, workspace, source);
	}

	/** Takes `source` out of `workspace`'s file: no longer watched or kept unless something else is there. */
	#unfileAt(source: AskedSource, workspace: WorkspaceId): void {
		removeFrom(this.#listsAt, workspace, source);
		if (!this.#watched(workspace)) this.#unfileWatched(workspace);
		if (!this.#keeps(workspace)) this.#forget(workspace);
	}

	/**
	 * Attaches a `RolePlaces` view for `source` (`under` `""`: Pi) told through `observer` (`role-places.ts`): answers
	 * its rows now, and tells their changes from then on until `detach`; `undefined` once closed.
	 */
	async attachRolePlaces(
		source: RolePlacesSource,
		observer: FollowObserver<unknown>,
	): Promise<FollowAttachment<readonly RolePlaceRow[]> | undefined> {
		if (!this.open) return undefined;
		const view = new RolePlacesView(
			this.listReads(),
			{ ...source, under: this.#resolved(source.under) },
			observer,
			(name, n) => this.#context.telemetry.metrics?.counter(name).add(n),
		);
		this.#hold(callerKeyOf(source.asker));
		this.#rolePlaces.add(view);
		if (source.activity) this.#rolePlacesActive.add(view);
		addTo(this.#rolePlacesOf, partyKey(source.asker), view);
		const rows = view.start();
		this.#fileRolePlaces(view);
		this.#context.telemetry.metrics?.counter(WORLD_ATTACHES).add(1);
		return { value: rows, detach: () => this.#detachRolePlaces(view) };
	}

	/** Stops `RolePlaces` view `view`. */
	#detachRolePlaces(view: RolePlacesView): void {
		if (!this.#rolePlaces.delete(view)) return;
		this.#unfileRolePlaces(view);
		this.#rolePlacesActive.delete(view);
		removeFrom(this.#rolePlacesOf, partyKey(view.source.asker), view);
		this.#release(callerKeyOf(view.source.asker));
	}

	/** Files `view` at its `under` and its roots, each filed below its ancestors (again: they may have moved). */
	#fileRolePlaces(view: RolePlacesView): void {
		const at = [...new Set([view.source.under, ...view.roots.map(({ workspace }) => workspace)])];
		for (const workspace of at) {
			addTo(this.#rolePlacesAt, workspace, view);
			this.#rolePlacesBelow.file(workspace, this.c);
		}
		this.#rolePlacesFiled.set(view, at);
	}

	/** Takes `view` out of where it is filed. */
	#unfileRolePlaces(view: RolePlacesView): void {
		for (const workspace of this.#rolePlacesFiled.get(view) ?? []) {
			removeFrom(this.#rolePlacesAt, workspace, view);
			if (!this.#rolePlacesAt.has(workspace)) this.#rolePlacesBelow.unfile(workspace);
		}
		this.#rolePlacesFiled.delete(view);
	}

	/**
	 * `apply`'s part for the `RolePlaces` views: each one the commit reaches, by key, takes what changed for it (a role
	 * row of its caller's parties on a workspace, its caller's groups, a line at, above or below where it is filed
	 * changed in where it sits, its Private flag or kind, or renamed; a listed line's row facts, for one asking for
	 * activity) and is filed again.
	 */
	#askRolePlaces(lines: readonly CachedChange<WorkspaceLine>[], pending: Pending): void {
		if (this.#rolePlaces.size === 0) return;
		const changes = new Map<RolePlacesView, RolePlacesChange>();
		const change = (view: RolePlacesView) => {
			let found = changes.get(view);
			if (found === undefined) {
				found = { groups: false, at: new Set(), renamed: new Set(), touched: new Set() };
				changes.set(view, found);
			}
			return found;
		};
		// A thing's row makes nobody present at a place: no root, no row of a place.
		for (const { party, place, onThing } of pending.roles) {
			if (onThing) continue;
			const { pathText } = this.c.workspaces.get({ workspace: place })!;
			for (const view of this.#readersIn(this.#rolePlacesOf, party)) change(view).at.add(pathText);
		}
		for (const person of pending.persons)
			for (const view of this.#rolePlacesOf.get(partyKey({ kind: "person", person })) ?? [])
				change(view).groups = true;
		for (const { before, after } of lines) {
			const changed = placesChange(before, after);
			if (changed === undefined) {
				// Only its row facts may have changed: the views asking for activity that list it, never a walk of the path.
				if (this.#rolePlacesActive.size === 0 || !activityChanged(before!, after!)) continue;
				for (const view of this.#rolePlacesActive)
					if (view.lists(after!.workspace)) change(view).touched.add(after!.workspace);
				continue;
			}
			for (const line of [before, after]) {
				if (line === undefined) continue;
				for (const view of this.#rolePlacesNear(line)) {
					if (changed === "name") change(view).renamed.add(line.workspace);
					else change(view).at.add(line.pathText);
				}
			}
		}
		for (const [view, changed] of changes) {
			view.apply(changed, this.#context);
			// Its roots move only with where places sit or whom its caller counts as: a rename or a turn's facts keep them.
			if (!changed.groups && changed.at.size === 0) continue;
			this.#unfileRolePlaces(view);
			this.#fileRolePlaces(view);
		}
	}

	/**
	 * The `RolePlaces` views a change of line `line` can reach: those filed at it or above it (it is in their `under`'s
	 * or a root's subtree), and those filed below it (it is on their rows' paths, or decides their roles), by key.
	 */
	#rolePlacesNear(line: WorkspaceLine): ReadonlySet<RolePlacesView> {
		const near = new Set<RolePlacesView>();
		for (const at of pathOfText(line.pathText)) for (const view of this.#rolePlacesAt.get(at) ?? []) near.add(view);
		for (const below of this.#rolePlacesBelow.under(line.workspace))
			for (const view of this.#rolePlacesAt.get(below) ?? []) near.add(view);
		return near;
	}

	/**
	 * Attaches one `TargetNames` workspaces side for `source` told through `observer` (`target-names-view.ts`), holding
	 * its asker's paths to presence (its inert rows) while attached: answers its rows now, and tells their changes from
	 * then on until `detach`; `undefined` once closed.
	 */
	async attachTargetWorkspaces(
		source: TargetWorkspacesSource,
		observer: FollowObserver<unknown>,
	): Promise<FollowAttachment<readonly TargetWorkspace[]> | undefined> {
		if (!this.open) return undefined;
		const paths = this.#paths.hold(source.asker);
		const view = workspacesView(this.listReads(), source, paths, observer);
		return { value: view.start(), detach: this.#heldTargetNames(view, () => paths.release()) };
	}

	/** Attaches one `TargetNames` things side (see `attachTargetWorkspaces`). */
	async attachTargetThings(
		source: TargetThingsSource,
		observer: FollowObserver<unknown>,
	): Promise<FollowAttachment<readonly TargetThing[]> | undefined> {
		if (!this.open) return undefined;
		const view = thingsView(this.listReads(), source, observer);
		for (const thing of source.ids) addTo(this.#targetThings, thing, view);
		const detach = this.#heldTargetNames(view, () => {
			for (const thing of source.ids) removeFrom(this.#targetThings, thing, view);
		});
		return { value: view.start(), detach };
	}

	/**
	 * Files held side `view` (its asker held, filed by their party and at its anchors); answers its detach, which unfiles
	 * it, then runs `letGo` (what its side holds besides).
	 */
	#heldTargetNames(view: AnyTargetNamesView, letGo: () => void): () => void {
		const { asker } = view;
		this.#hold(callerKeyOf(asker));
		this.#targetNames.add(view);
		addTo(this.#targetNamesOf, partyKey(asker), view);
		this.#fileTargetNames(view);
		this.#context.telemetry.metrics?.counter(WORLD_ATTACHES).add(1);
		return () => {
			if (!this.#targetNames.delete(view)) return;
			this.#unfileTargetNames(view);
			removeFrom(this.#targetNamesOf, partyKey(asker), view);
			letGo();
			this.#release(callerKeyOf(asker));
		};
	}

	/**
	 * Files `view` at its anchors now, each filed below its ancestors: the workspaces it asks about (one not there yet
	 * too: its line's making reaches it), the places of the things it asks about that have one, and a things side's `at`
	 * for every thing (a change there, or above it, may let its asker in on one coming down).
	 */
	#fileTargetNames(view: AnyTargetNamesView): void {
		const anchors = new Map<WorkspaceId, RowKey[]>();
		// A workspaces side's ids are workspace ids, a things side's thing ids.
		if (view.side === "workspaces") for (const id of view.ids) anchors.set(id as WorkspaceId, [id]);
		else
			for (const thing of view.ids as readonly ThingId[]) {
				const place = this.c.places.get({ thing })?.workspace;
				if (place === undefined) continue;
				const anchored = anchors.get(place);
				if (anchored === undefined) anchors.set(place, [thing]);
				else anchored.push(thing);
			}
		if (view.at !== undefined) anchors.set(view.at, [...new Set([...(anchors.get(view.at) ?? []), ...view.ids])]);
		for (const workspace of anchors.keys()) {
			addTo(this.#targetNamesAt, workspace, view);
			this.#targetNamesBelow.file(workspace, this.c);
		}
		this.#targetAnchors.set(view, anchors);
	}

	/** Takes `view` out of where it is filed. */
	#unfileTargetNames(view: AnyTargetNamesView): void {
		for (const workspace of this.#targetAnchors.get(view)!.keys()) {
			removeFrom(this.#targetNamesAt, workspace, view);
			if (!this.#targetNamesAt.has(workspace)) this.#targetNamesBelow.unfile(workspace);
		}
		this.#targetAnchors.delete(view);
	}

	/**
	 * `apply`'s part for the held `TargetNames` sides, after the paths to presence were built again: each view the
	 * commit reaches, by key, asked whole (`#targetNamesWhole`) or patched by key (`#targetNamesPatches`), and filed
	 * again where its anchors may have moved.
	 */
	#askTargetNames(changes: TargetNamesChanges, pending: Pending): void {
		if (this.#targetNames.size === 0) return;
		const whole = this.#targetNamesWhole(changes, pending);
		const { patches, refiled } = this.#targetNamesPatches(changes);
		for (const view of whole) this.#askTargetWhole(view);
		for (const [view, keys] of patches) {
			if (whole.has(view) || !this.#targetNames.has(view)) continue;
			this.#context.telemetry.metrics?.counter(TARGET_NAMES_PATCHES).add(keys.size);
			view.patch(keys, this.#context);
		}
		for (const view of refiled) {
			if (!this.#targetNames.has(view)) continue;
			this.#unfileTargetNames(view);
			this.#fileTargetNames(view);
		}
	}

	/**
	 * The `TargetNames` sides a commit asks whole: whose asker's standing changed, by a role row of a party they count
	 * as (anywhere, its place gone too), their person (groups, owner flag), or a thing a row of their parties is on moved
	 * (where their path to presence starts).
	 */
	#targetNamesWhole(changes: TargetNamesChanges, pending: Pending): ReadonlySet<AnyTargetNamesView> {
		const whole = new Set<AnyTargetNamesView>();
		const ofParty = (party: PartyKey) => {
			for (const view of this.#readersIn(this.#targetNamesOf, party)) whole.add(view);
		};
		for (const { before, after } of changes.roles) ofParty((after ?? before)!.partyKey);
		for (const person of pending.persons) ofParty(partyKey({ kind: "person", person }));
		for (const { before, after } of changes.places) {
			if (before === undefined || after === undefined || before.workspace === after.workspace) continue;
			for (const { partyKey: party } of this.c.roles.index("here").get(after.thing).values()) ofParty(party);
		}
		return whole;
	}

	/**
	 * The ids a commit patches in the `TargetNames` sides, and the sides to file again: by its lines
	 * (`#targetNamesByLines`), by its things (`#targetNamesByThings`) and by what it changed of what comes down to a
	 * things side's `at` (`#targetNamesAvailable`).
	 */
	#targetNamesPatches(changes: TargetNamesChanges): {
		readonly patches: ReadonlyMap<AnyTargetNamesView, ReadonlySet<RowKey>>;
		readonly refiled: ReadonlySet<AnyTargetNamesView>;
	} {
		const patches = new Map<AnyTargetNamesView, Set<RowKey>>();
		const refiled = new Set<AnyTargetNamesView>();
		this.#targetNamesByLines(changes.lines, patches, refiled);
		this.#targetNamesByThings(changes, patches, refiled);
		this.#targetNamesAvailable(changes, patches);
		return { patches, refiled };
	}

	/**
	 * The ids `lines` reach, into `patches`: those anchored at a line renamed, made, gone, moved, made Private or of
	 * another kind; for such a line whose parent the commit didn't change too, those anchored below it, and a workspaces
	 * side's above it (inert there may turn). A line whose parent changed in the commit is below that parent, whose pass
	 * reaches what is below and above it; a line filed without a line of its own (archived when asked) is reached as
	 * itself. The sides anchored at or below a structural line go into `refiled`.
	 */
	#targetNamesByLines(
		lines: TargetNamesChanges["lines"],
		patches: Map<AnyTargetNamesView, Set<RowKey>>,
		refiled: Set<AnyTargetNamesView>,
	): void {
		const patchAt = (workspace: WorkspaceId, workspacesOnly: boolean) => {
			for (const view of this.#targetNamesAt.get(workspace) ?? []) {
				if (workspacesOnly && view.side !== "workspaces") continue;
				for (const key of this.#targetAnchors.get(view)!.get(workspace)!) addTo(patches, view, key);
			}
		};
		const structural = lines.filter(({ before, after }) => placesChange(before, after) === "structure");
		const changed = new Set(structural.map(({ before, after }) => (after ?? before)!.workspace));
		for (const { before, after } of lines)
			if (placesChange(before, after) === "name") patchAt(after!.workspace, false);
		for (const { before, after } of structural) {
			const workspace = (after ?? before)!.workspace;
			const below = [...this.#targetNamesBelow.under(workspace)];
			for (const at of [workspace, ...below])
				for (const view of this.#targetNamesAt.get(at) ?? []) refiled.add(view);
			patchAt(workspace, false);
			if ((before !== undefined && changed.has(before.parent)) || (after !== undefined && changed.has(after.parent)))
				continue;
			for (const at of below) patchAt(at, false);
			for (const line of [before, after]) {
				if (line === undefined) continue;
				for (const at of pathOfText(line.pathText)) if (at !== workspace) patchAt(at, true);
			}
		}
	}

	/**
	 * The ids a commit's things reach, into `patches`: a thing asked about renamed, made or gone, or its place made, moved
	 * or gone; the sides asking about a thing whose place moved go into `refiled`.
	 */
	#targetNamesByThings(
		changes: TargetNamesChanges,
		patches: Map<AnyTargetNamesView, Set<RowKey>>,
		refiled: Set<AnyTargetNamesView>,
	): void {
		const things = new Set<ThingId>();
		for (const { before, after } of changes.things)
			if (before === undefined || after === undefined || before.name !== after.name)
				things.add((after ?? before)!.thing);
		for (const { before, after } of changes.places) {
			if (before?.workspace === after?.workspace) continue;
			const { thing } = (after ?? before)!;
			things.add(thing);
			for (const view of this.#targetThings.get(thing) ?? []) refiled.add(view);
		}
		for (const thing of things) for (const view of this.#targetThings.get(thing) ?? []) addTo(patches, view, thing);
	}

	/**
	 * The ids a commit's changes of what comes down reach, into `patches`: every id of the things sides whose `at` is at
	 * or below a workspace where a switch, a thing's place (made, moved or gone: both ends, an `override` kind's thing
	 * there replacing one from above) or whether it shows things from above changed. A side without `at` reads none of
	 * it (a thing's home doesn't hang on switches).
	 */
	#targetNamesAvailable(changes: TargetNamesChanges, patches: Map<AnyTargetNamesView, Set<RowKey>>): void {
		const changed = new Set<WorkspaceId>();
		for (const { before, after } of changes.switches) changed.add((after ?? before)!.workspace);
		for (const { before, after } of changes.places) {
			if (before !== undefined) changed.add(before.workspace);
			if (after !== undefined) changed.add(after.workspace);
		}
		for (const { before, after } of changes.lines)
			if (before !== undefined && after !== undefined && before.showsThings !== after.showsThings)
				changed.add(after.workspace);
		for (const workspace of changed)
			for (const at of [workspace, ...this.#targetNamesBelow.under(workspace)])
				for (const view of this.#targetNamesAt.get(at) ?? []) {
					if (view.at !== at) continue;
					for (const key of this.#targetAnchors.get(view)!.get(at)!) addTo(patches, view, key);
				}
	}

	/** Asks `TargetNames` side `view` again whole (counted: `TARGET_NAMES_ASKS`), unless its holder let go of it. */
	#askTargetWhole(view: AnyTargetNamesView): void {
		if (!this.#targetNames.has(view)) return;
		this.#context.telemetry.metrics?.counter(TARGET_NAMES_ASKS).add(1);
		view.askAll(this.#context);
	}

	/**
	 * Files `source` where commits find it, its workspace watched, before the caller starts it (its first computation
	 * keeps that workspace's result from then on: `#keeps`).
	 */
	#fileList<A extends AskedSource>(source: A): A {
		const { workspace, asker } = source.spec;
		this.#fileAt(source, workspace);
		this.#lists.add(source);
		this.#hold(callerKeyOf(asker));
		if (asker.kind !== "server") addTo(this.#listsOf, partyKey(asker), source);
		this.#context.telemetry.metrics?.counter(WORLD_ATTACHES).add(1);
		return source;
	}

	/** Stops `list`; its workspace's memo goes with the last watcher unless workspaces below keep it. */
	#detachList(list: AskedSource): void {
		if (!this.#lists.delete(list)) return;
		this.#release(callerKeyOf(list.spec.asker));
		this.#pickers.delete(list);
		this.#newestFirst.delete(list);
		if (list instanceof RowsSource && (this.#links.delete(list) || this.#linkPeople.delete(list)))
			this.#linkExpiries.dropOwner(list);
		this.#everywhere.delete(list);
		this.#previews.delete(list);
		const docked = this.#dockOf.get(list);
		if (docked !== undefined) {
			this.#dockOf.delete(list);
			removeFrom(this.#docks, docked, list);
		}
		for (const key of this.#shown.get(list) ?? []) removeFrom(this.#showing, key, list);
		this.#shown.delete(list);
		this.#agentsShown.delete(list);
		const { workspace, asker } = list.spec;
		if (asker.kind !== "server") removeFrom(this.#listsOf, partyKey(asker), list);
		this.#unfileAt(list, workspace);
	}

	/**
	 * A changed workspace line: a change of what decides access drops the memos at and below it; a line made, moved or
	 * gone marks the watched workspaces at and below it to be filed under their ancestors again in `apply` (once each,
	 * from their final path, however many of their lines a commit restores; a gone one under none, its watch kept for
	 * its return); a parent left without workspaces below it and unwatched forgets its memo.
	 */
	#line(pending: Pending, before: WorkspaceLine | undefined, after: WorkspaceLine | undefined): void {
		if (before !== undefined && after !== undefined && !decidesAccess(before, after)) return;
		pending.presence = true;
		// A line moved or made Private changes where readers stand at the places docks name (a rename is asked apart); so
		// does a cut with live lines still below it (its subtree gives nothing from the cut on, its rows cleared later). A
		// line made, or one cleared with nothing below, names no elevation (one gone with its place is its own change).
		const cut =
			before !== undefined &&
			after === undefined &&
			this.c.workspaces.index("children").get(before.workspace).size > 0;
		const standing =
			before !== undefined &&
			after !== undefined &&
			(before.pathText !== after.pathText || before.private !== after.private);
		if (cut || standing) pending.docksAll = true;
		const workspace = (after ?? before)!.workspace;
		this.#changedAt(pending, workspace);
		const moved = before === undefined || after === undefined || before.pathText !== after.pathText;
		// Whose role holds where changed (a place in the tree, a line made or gone, a Private flag): rare, so every
		// caller's memoized roles go, rather than a walk of them.
		if (moved || before.private !== after.private) this.#dropAllRoles();
		if (moved) {
			if (this.#watched(workspace)) pending.refiled.add(workspace);
			for (const below of this.#watchedBelow.under(workspace)) pending.refiled.add(below);
		}
		const left = before?.parent;
		if (left !== undefined && left !== after?.parent && !this.#keeps(left)) this.#forget(left);
	}

	/** Changed rows of a table filed by workspace: each drops the memos at and below its workspace. */
	#rows(pending: Pending, changes: readonly CachedChange<{ readonly workspace: WorkspaceId }>[]): void {
		for (const { before, after } of changes) {
			// A thing moved is one place row changed: where it was and where it is.
			if (before !== undefined) this.#changedAt(pending, before.workspace);
			if (after !== undefined && after.workspace !== before?.workspace) this.#changedAt(pending, after.workspace);
		}
	}

	/**
	 * A changed role row `row`: its party's memoized roles at and below its place go (a row on a thing changes no
	 * place's role: only the thing's, computed per answer), and the views of its party there are asked (`#askGives`).
	 * A row whose place is gone in this commit asks nothing: its views are asked by the line's or the link's change.
	 */
	#roleRow(pending: Pending, row: PartyRowLine): void {
		pending.presence = true;
		const party = row.partyKey;
		pending.parties.add(party);
		const line = this.c.workspaces.get({ workspace: asWorkspace(row.at) });
		if (line !== undefined) {
			this.#dropRoles(party, line);
			pending.roles.push({ party, place: line.workspace, onThing: false });
			return;
		}
		const place = this.c.places.get({ thing: asThing(row.at) });
		if (place !== undefined) pending.roles.push({ party, place: place.workspace, onThing: true });
	}

	/** Person `person`'s groups or owner flag changed: their memoized roles go, their views and lists asked. */
	#personChanged(pending: Pending, person: PersonId): void {
		pending.persons.add(person);
		pending.presence = true;
		this.#dropCallerRoles(callerKeyOf({ kind: "person", person }));
	}

	/**
	 * The role memo the access rules read and fill (`RoleMemo`): kept only where asked again and again (`#keeps`: a
	 * workspace with workspaces below it, or a watched one), so memory follows the containers and the views.
	 */
	readonly #roleMemo: RoleMemo = {
		get: (key, workspace) => this.#roles.get(key)?.at.get(workspace)?.role,
		set: (who, line, role) => {
			const { workspace } = line;
			if (!this.#holds.has(who.key) || !this.#keeps(workspace)) return;
			let memos = this.#roles.get(who.key);
			if (memos === undefined) {
				memos = { parties: partyKeysOf(who), at: new Map() };
				this.#roles.set(who.key, memos);
				for (const party of memos.parties) addTo(this.#rolesOf, party, who.key);
			}
			memos.at.set(workspace, { role, path: line.pathText });
			addTo(this.#rolesAt, workspace, who.key);
		},
	};

	/**
	 * The memoized roles of callers counting as `party` at and below `line` go: each such caller's memos compared by
	 * their path text (no read), a caller left with none forgotten.
	 */
	#dropRoles(party: PartyKey, line: WorkspaceLine): void {
		for (const key of [...(this.#rolesOf.get(party) ?? [])]) {
			const memos = this.#roles.get(key)!;
			for (const [workspace, { path }] of memos.at) {
				if (path.startsWith(line.pathText)) this.#dropRoleAt(key, memos, workspace);
			}
		}
	}

	/** Caller `key`'s memoized role at `workspace` goes; a caller left with none, wholly. */
	#dropRoleAt(key: string, memos: RoleMemos, workspace: WorkspaceId): void {
		memos.at.delete(workspace);
		removeFrom(this.#rolesAt, workspace, key);
		if (memos.at.size === 0) this.#dropCallerRoles(key);
	}

	/** Caller `key`'s memoized roles go (whom they count as may have changed). */
	#dropCallerRoles(key: string): void {
		const memos = this.#roles.get(key);
		if (memos === undefined) return;
		this.#roles.delete(key);
		for (const party of memos.parties) removeFrom(this.#rolesOf, party, key);
		for (const workspace of memos.at.keys()) removeFrom(this.#rolesAt, workspace, key);
	}

	/** Every caller's memoized roles go. */
	#dropAllRoles(): void {
		this.#roles.clear();
		this.#rolesOf.clear();
		this.#rolesAt.clear();
	}

	/** Caller `key` holds one more thing. */
	#hold(key: string): void {
		this.#holds.set(key, (this.#holds.get(key) ?? 0) + 1);
	}

	/** Caller `key` let go of one hold; with its last, its memoized roles go. */
	#release(key: string): void {
		const left = this.#holds.get(key)! - 1;
		if (left > 0) this.#holds.set(key, left);
		else {
			this.#holds.delete(key);
			this.#dropCallerRoles(key);
		}
	}

	/** The memoized roles at `workspace`, no longer kept, go (each caller's; one left with none, wholly). */
	#forgetRoles(workspace: WorkspaceId): void {
		for (const key of [...(this.#rolesAt.get(workspace) ?? [])])
			this.#dropRoleAt(key, this.#roles.get(key)!, workspace);
	}

	/** Something that decides access changed at `workspace`: its memo and the memos below it dropped (the memo tree). */
	#changedAt(pending: Pending, workspace: WorkspaceId): void {
		pending.workspaces.add(workspace);
		this.#dropMemo(workspace);
	}

	/** Drops `workspace`'s memo and every memo below it (the memo tree). */
	#dropMemo(workspace: WorkspaceId): void {
		const memo = this.#memos.get(workspace);
		if (memo !== undefined) {
			this.#memos.delete(workspace);
			removeFrom(this.#memoKids, memo.parent, workspace);
		}
		const kids = this.#memoKids.get(workspace);
		if (kids === undefined) return;
		this.#memoKids.delete(workspace);
		for (const kid of kids) this.#dropMemo(kid);
	}

	/** Forgets `workspace`'s memo (it no longer meets `#keeps`). */
	#forget(workspace: WorkspaceId): void {
		this.#dropMemo(workspace);
		this.#forgetRoles(workspace);
	}

	/** Whether `workspace` is watched: a view at it, or a group view looking at it. */
	#watched(workspace: WorkspaceId): boolean {
		return this.#viewsAt.has(workspace) || this.#groupViewsAt.has(workspace) || this.#listsAt.has(workspace);
	}

	/** Files watched `workspace` under its ancestors (again: its line made, moved or gone). */
	#fileWatched(workspace: WorkspaceId): void {
		this.#watchedBelow.file(workspace, this.c);
	}

	/** Takes `workspace` out of its ancestors' files (no longer watched). */
	#unfileWatched(workspace: WorkspaceId): void {
		this.#watchedBelow.unfile(workspace);
	}

	/** The watched workspaces at and below each of `changed`, by key. */
	#watchedUnder(changed: ReadonlySet<WorkspaceId>): ReadonlySet<WorkspaceId> {
		if (changed.size === 0) return NO_WORKSPACES;
		const watched = new Set<WorkspaceId>();
		for (const workspace of changed) {
			if (this.#watched(workspace)) watched.add(workspace);
			for (const below of this.#watchedBelow.under(workspace)) watched.add(below);
		}
		return watched;
	}

	/**
	 * Renamed things (no access changed by it): each routed by key to the views not asked already at and below the
	 * workspace it lives in that answer for it, its new name read once; each such view patched once, for its own.
	 */
	#renamed(things: ReadonlySet<ThingId>, asked: ReadonlySet<View>): void {
		const names = new Map<ThingId, string | undefined>();
		const answers = (view: View, thing: ThingId) => view.last[thing] !== undefined;
		for (const [view, renamed] of this.#routed(things, asked, answers)) this.#rename(view, renamed, names);
	}

	/**
	 * `view`'s answers with each of `things` (each answered for) under its name, read once into `names` for every view;
	 * told when one changed.
	 */
	#rename(view: View, things: readonly ThingId[], names: Map<ThingId, string | undefined>): void {
		const before = view.last;
		let after: Record<string, Answer> | undefined;
		for (const thing of things) {
			const answer = before[thing]!;
			if (!names.has(thing)) names.set(thing, this.c.things.get({ thing })?.name);
			const name = names.get(thing);
			if (name === undefined || answer.name === name) continue;
			after ??= { ...before };
			after[thing] = { ...answer, name };
		}
		if (after === undefined) return;
		this.#context.telemetry.metrics?.counter(WORLD_RENAMES).add(1);
		this.#tell(view, after);
	}

	/** Asks `view` again: tells its observer the answers when they changed. */
	#ask(view: View): void {
		if (!this.#views.has(view)) return;
		this.#context.telemetry.metrics?.counter(WORLD_ASKS).add(1);
		const after = this.#answers(view);
		if (after !== view.last) this.#tell(view, after);
	}

	/** Tells `view`'s observer its new answers `after`. */
	#tell(view: View, after: Answers): void {
		const before = view.last;
		view.last = after;
		try {
			view.observer.advance(
				{ kind: "value", value: after, ops: opsBetween(before, after), retired: false },
				this.#context,
			);
		} catch (error) {
			reportError("things: a watcher of the World failed", error, this.#context);
		}
	}

	/** Stops `view`; its workspace's memo goes with its last view unless workspaces below keep it. */
	#detach(view: View): void {
		if (!this.#views.delete(view)) return;
		if (view.caller.kind !== "new-agents") this.#release(callerKeyOf(view.caller));
		removeFrom(this.#viewsAt, view.workspace, view);
		if (view.caller.kind === "person") removeFrom(this.#viewsOf, view.caller.person, view);
		for (const party of view.parties) removeFrom(this.#viewsByParty, party, view);
		if (!this.#watched(view.workspace)) this.#unfileWatched(view.workspace);
		if (!this.#keeps(view.workspace)) this.#forget(view.workspace);
	}

	/** Stops group view `view`. */
	#detachGroup(view: GroupView): void {
		if (!this.#groupViews.delete(view)) return;
		this.#release(callerKeyOf(view.caller));
		this.#unindexGroupView(view);
	}

	/** Files `view` under the workspaces it looked at and the keys a commit must touch to change it. */
	#indexGroupView(view: GroupView): void {
		for (const at of view.looked) {
			if (!this.#watched(at)) this.#fileWatched(at);
			addTo(this.#groupViewsAt, at, view);
		}
		for (const key of view.keys) addTo(this.#groupViewsOf, key, view);
	}

	/** Takes `view` out of both indexes. */
	#unindexGroupView(view: GroupView): void {
		for (const at of view.looked) {
			removeFrom(this.#groupViewsAt, at, view);
			if (!this.#watched(at)) this.#unfileWatched(at);
		}
		for (const key of view.keys) removeFrom(this.#groupViewsOf, key, view);
	}

	/**
	 * Asks again the group views `pending` can change, found through their indexes: one whose person, party, group or
	 * one of the person's groups changed looks anew (where they meet too); one that looked at a changed workspace
	 * (`watched`: at and below the changed ones) looks again where they meet.
	 */
	#askGroups(pending: Pending, watched: ReadonlySet<WorkspaceId>): void {
		const anew = new Set<GroupView>();
		for (const key of pending.persons) for (const view of this.#groupViewsOf.get(key) ?? []) anew.add(view);
		for (const key of pending.parties) for (const view of this.#groupViewsOf.get(key) ?? []) anew.add(view);
		const again = new Set<GroupView>();
		for (const at of watched) {
			for (const view of this.#groupViewsAt.get(at) ?? []) if (!anew.has(view)) again.add(view);
		}
		for (const view of anew) this.#askGroup(view, true);
		for (const view of again) this.#askGroup(view, false);
	}

	/**
	 * Asks group view `view` again (`anew`: where the group and its caller meet too, else at the meetings it kept):
	 * tells its observer a changed access.
	 */
	#askGroup(view: GroupView, anew: boolean): void {
		if (!this.#groupViews.has(view)) return;
		this.#context.telemetry.metrics?.counter(WORLD_GROUP_ASKS).add(1);
		const before = view.last;
		this.#unindexGroupView(view);
		const who = this.rules.who(view.caller);
		if (anew) this.#groupAccess(view, who);
		else this.#judgeGroup(view, who);
		this.#indexGroupView(view);
		if (view.last === before) return;
		try {
			view.observer.advance(
				{ kind: "value", value: view.last, ops: [["r", view.last]], retired: false },
				this.#context,
			);
		} catch (error) {
			reportError("things: a watcher of the World failed", error, this.#context);
		}
	}

	/**
	 * What `view`'s caller (`who`) may do with its group now (target §10), where they meet found anew (`meetings`:
	 * keyed reads of their lines), then judged (`#judgeGroup`).
	 */
	#groupAccess(view: GroupView, who: Who): void {
		const target = partyKey({ kind: "group", group: view.group });
		const { caller } = view;
		const { entries } = who;
		const keys = new Set<PartyKey | PersonId>([target]);
		if (caller.kind !== "server") keys.add(partyKey(caller));
		if (caller.kind === "person") keys.add(caller.person);
		for (const group of entries?.groups ?? []) keys.add(group);
		view.keys = keys;
		const parties = caller.kind === "person" ? [partyKey(caller), ...(entries?.groups ?? [])] : [];
		view.meetings = parties.length === 0 ? NO_WORKSPACES : this.rules.meetings(parties, target);
		this.#judgeGroup(view, who);
	}

	/**
	 * `view`'s access at its kept meetings: the manager check (an owner for a `people`-managed group; Share at the
	 * managing workspace itself for a workspace-managed one; nobody here for one a provider or a plugin manages) gives
	 * `change`; a manager, an owner, a member, or a person present where the group is put in may `see`. Records where
	 * it looked.
	 */
	#judgeGroup(view: GroupView, who: Who): void {
		const looked = new Set<WorkspaceId>();
		view.looked = looked;
		view.last = this.rules.groupAccess(view.group, who, { kind: "meetings", meetings: view.meetings, looked });
	}

	/**
	 * The view's answers now (target §11): for each available thing what the caller's role on it gives, and on the
	 * workspace itself what their role there gives; the caller's parties filed for the view (a role row of one asks
	 * it). The last answers when nothing differs, and each unchanged thing's answer object kept.
	 */
	#answers(view: View): Answers {
		const rules = this.rules;
		const access = this.#accessOf(view.workspace);
		const { caller } = view;
		if (caller.kind === "new-agents") return this.#newAgentsAnswers(view, access);
		const who = rules.who(caller);
		this.#fileParties(view, partyKeysOf(who));
		const last = view.last;
		const answers: Record<string, Answer> = {};
		const depths = rules.depths(view.workspace);
		let same = true;
		let size = 0;
		const put = (thing: ThingOrWorkspaceId, answer: Answer | undefined) => {
			if (answer === undefined) return;
			const before = last[thing];
			if (sameAnswer(before, answer)) answers[thing] = before!;
			else {
				answers[thing] = answer;
				same = false;
			}
			size++;
		};
		for (const [thing, given] of access.things)
			put(thing, rules.thingAnswer(view.workspace, thing, given, depths, who));
		if (access.own !== undefined) put(access.own, rules.ownAnswer(view.workspace, access.own, who, view));
		return same && size === Object.keys(last).length ? last : answers;
	}

	/**
	 * What a new session's own agents get in `view`'s workspace (`NEW_AGENTS`): on each available thing the ticks
	 * Participant has for agents and Editor's `here` ones (`AccessRules.newAgentsTicks`); the last answers when nothing
	 * differs.
	 */
	#newAgentsAnswers(view: View, access: WorkspaceAccess): Answers {
		const kinds = this.#kinds();
		const depths = this.rules.depths(view.workspace);
		const answers: Record<string, Answer> = {};
		let same = true;
		for (const [thing, given] of access.things) {
			const answer = this.#newAgentsAnswer(view.workspace, thing, given, depths, kinds);
			if (answer === undefined) continue;
			const before = view.last[thing];
			if (sameAnswer(before, answer)) answers[thing] = before!;
			else {
				answers[thing] = answer;
				same = false;
			}
		}
		return same && Object.keys(answers).length === Object.keys(view.last).length ? view.last : answers;
	}

	/** Thing `thing`'s answer for a new session's own agents in `workspace` (`NEW_AGENTS`); `undefined`: none. */
	#newAgentsAnswer(
		workspace: WorkspaceId,
		thing: ThingId,
		given: ThingHere,
		depths: ReadonlyMap<WorkspaceId, number>,
		kinds: Kinds,
	): Answer | undefined {
		const name = this.c.things.get({ thing })?.name;
		if (name === undefined) return undefined;
		const ticks = [...this.rules.newAgentsTicks(workspace, thing)].sort();
		return thingAnswerOf(given.kind, ticks, depths.get(given.at) ?? 0, name, kinds);
	}

	/** Files `view` under `parties` (its caller's now), unfiling those it no longer counts as. */
	#fileParties(view: View, parties: readonly PartyKey[]): void {
		if (parties.length === view.parties.length && parties.every((party, i) => party === view.parties[i])) return;
		for (const party of view.parties) removeFrom(this.#viewsByParty, party, view);
		view.parties = parties;
		for (const party of parties) addTo(this.#viewsByParty, party, view);
	}

	/**
	 * Pi's id: the one line without a parent, read at its first use (Pi is made before the World is first attached to
	 * and never goes, so it is fixed for the World's life; none then is the store's bug, thrown).
	 */
	get pi(): WorkspaceId {
		this.#pi ??= this.c.workspaces.index("children").get(NO_PARENT).values().next().value?.workspace;
		if (this.#pi === undefined) throw new Error("things: the World has no Pi");
		return this.#pi;
	}

	/**
	 * The workspace `workspace` names for `Workspace`'s, `ThingsList`'s and the Pi-wide lists' sources: itself, or Pi for
	 * `""` (`PI_WORKSPACE`).
	 */
	#resolved(workspace: WorkspaceId): WorkspaceId {
		return workspace === "" ? this.pi : workspace;
	}

	/** The make catalog in use, built at its first use. */
	#catalogNow(): MakeCatalog {
		this.#catalog ??= this.#makeCatalog();
		return this.#catalog;
	}

	/**
	 * What workspace `workspace` ends up with: from its memo, else computed from its parent's and its entries, memoized
	 * where it is asked again (`#keeps`).
	 */
	#accessOf(workspace: WorkspaceId): WorkspaceAccess {
		const memo = this.#memos.get(workspace);
		if (memo !== undefined) return memo.access;
		const computed = computeAccess(this.c, workspace, (parent) => this.#accessOf(parent), this.#kinds());
		// A workspace that does not exist, or whose line above is cut (a removal under way), gives nothing.
		if (computed === undefined) return GONE;
		this.#context.telemetry.metrics?.counter(WORLD_COMPUTES).add(1);
		if (this.#keeps(workspace)) {
			this.#memos.set(workspace, computed);
			addTo(this.#memoKids, computed.parent, workspace);
		}
		return computed.access;
	}

	/** Whether `id`'s result is memoized: workspaces below it ask for it, or a view watches it. */
	#keeps(id: WorkspaceId): boolean {
		return this.#viewsAt.has(id) || this.#listsAt.has(id) || this.c.workspaces.index("children").get(id).size > 0;
	}

	/**
	 * Whether viewer `state` sees line `line` (a view's admission of a line): not under a cut line; the server always;
	 * anyone else with a role there (target §11: presence is a role), memoized per viewer and workspace.
	 */
	#seesLine(state: ViewerState, line: WorkspaceLine): boolean {
		if (line.parent !== NO_PARENT && this.#accessOf(line.parent) === GONE) return false;
		const { viewer } = state;
		if (viewer.kind === "server") return true;
		return this.rules.presentAt(line.workspace, this.#viewerWho(state, viewer));
	}

	/**
	 * List viewer `state` (a person, a group alone, or a session's agents) as the rules read it: their parties as the
	 * view keeps them, made again only when those change; a person's and an agent's memoized roles are their callers'.
	 */
	#viewerWho(state: ViewerState, viewer: ListViewer): Who {
		const kept = this.#viewers.get(state);
		if (kept !== undefined && kept.parties === state.parties) return kept.who;
		const { parties } = state;
		const who: Who = {
			key: viewerMemoKey(viewer),
			entries: undefined,
			server: false,
			parties: { own: parties[0]!, groups: parties.slice(1) },
			audience: viewer.kind === "agent" ? "agents" : "people",
		};
		this.#viewers.set(state, { parties, who });
		return who;
	}

	/**
	 * Whether owner `state` sees thing `row` at its place `workspace` (a view's admission of a thing: a Selection of
	 * thing kinds is an owner's only): the line is seen, and the owner's Admin (their row at Pi passes everything) gives a
	 * tick of the kind for people; the server sees every thing at a line it sees.
	 */
	#ownerSeesThing(state: ViewerState, row: ThingLine, workspace: WorkspaceId): boolean {
		if (!state.owner) return false;
		const line = this.c.workspaces.get({ workspace });
		if (line === undefined || !this.#seesLine(state, line)) return false;
		// A thing device policy holds back is in no owner's view (but one whose kind isn't registered, listed as
		// unavailable); the server's only where the block binds it.
		const block = this.rules.blocked(row);
		if (block !== undefined && block.reason !== "unregistered") {
			if (state.viewer.kind !== "server" || bindsServer(block)) return false;
		}
		if (state.viewer.kind === "server") return true;
		return this.#kinds().tableOf(row.kind).rungs.people[admin].size > 0;
	}

	/**
	 * The kinds of the things living right in `line` (its places, index `here`: a workspace's few) that viewer `state`
	 * is let in on there as a list has them (`listedThingAnswer`: a kind no plugin registers stays, a thing device policy
	 * holds back goes), fixed ones left out: sorted, each once; none in one shared array.
	 */
	#kindsHere(state: ViewerState, line: WorkspaceLine): KindName[] {
		const places = this.c.places.index("here").get(line.workspace);
		if (places.size === 0) return NO_KINDS;
		const { viewer } = state;
		const who = viewer.kind === "server" ? this.rules.who(SERVER) : this.#viewerWho(state, viewer);
		const kinds = new Set<KindName>();
		for (const { thing, kind } of places.values()) {
			if (kinds.has(kind)) continue;
			const row = this.c.things.get({ thing });
			if (row === undefined || row.fixed) continue;
			// Living here: available here as its own place gives it (`accessHere`), no depth to read.
			const given = { kind, at: line.workspace };
			if (this.rules.listedThingAnswer(line.workspace, thing, given, NO_DEPTHS, who) !== undefined) kinds.add(kind);
		}
		return kinds.size === 0 ? NO_KINDS : [...kinds].sort();
	}

	/** The workspace kinds and thing kinds `rows` selects now: those named, an interface's, or every registered one. */
	#kindsOf(rows: ViewSpec["rows"]): { readonly lines: ReadonlySet<KindName>; readonly things: ReadonlySet<KindName> } {
		const lines = new Set<KindName>();
		const things = new Set<KindName>();
		const kinds = this.#kinds();
		const catalog = this.#catalogNow();
		for (const kind of catalog.kinds) {
			if (selectsKind(rows, kind.name, kinds, catalog)) (kind.kind === "workspace" ? lines : things).add(kind.name);
		}
		return { lines, things };
	}
}

/**
 * What a line's change is for a `RolePlaces` view or a `TargetNames` side: in where it sits (made, gone, moved), its
 * Private flag or its kind (`structure`: roles, presence and rows change at, below and above it), only its name
 * (`name`: paths change; a `TargetNames` row of it), or nothing either shows.
 */
function placesChange(
	before: WorkspaceLine | undefined,
	after: WorkspaceLine | undefined,
): "structure" | "name" | undefined {
	if (
		before === undefined ||
		after === undefined ||
		before.pathText !== after.pathText ||
		before.private !== after.private ||
		before.kind !== after.kind
	)
		return "structure";
	return before.name === after.name ? undefined : "name";
}

/** Whether a line's change, in place, changed what a `RolePlaces` row's activity shows (its touch or attention). */
function activityChanged(before: WorkspaceLine, after: WorkspaceLine): boolean {
	return before.touchedAt !== after.touchedAt || before.attention !== after.attention;
}

/** A computed value never patched by key, only asked (`ThingPlace`'s: what a row shows changes nothing of it). */
const UNKEYED = { shows: undefined, keys: [] } as const;

/** What a `Locate` source shows a patch by: its thing, or its person or group (a party's key), else nothing. */
function targetOf(source: KeyedSource & { readonly kind: "locate" }): {
	readonly shows: Shows | undefined;
	readonly keys: readonly RowKey[];
} {
	if (source.thing !== "") return { shows: "things", keys: [source.thing] };
	if (source.person !== "") return { shows: "parties", keys: [partyKey({ kind: "person", person: source.person })] };
	if (source.group !== "") return { shows: "parties", keys: [partyKey({ kind: "group", group: source.group })] };
	return { shows: undefined, keys: [] };
}

/**
 * Whether a thing's row changed in what judges it (what it runs, its mark, its keeper): judged again by key. What it
 * runs is compared by value: the cache decodes a changed row afresh, so any other column's change gives a new object.
 */
function judgesOtherwise(before: ThingLine, after: ThingLine): boolean {
	if (before.runsState !== after.runsState || before.runsMark !== after.runsMark) return true;
	if (before.keptBy !== after.keptBy || before.keptFile !== after.keptFile) return true;
	// The column holds only what `RunsFacts` writes: a placed value, or none.
	const a = before.runs as ThingRuns | undefined;
	const b = after.runs as ThingRuns | undefined;
	return a === undefined || b === undefined ? a !== b : !sameRuns(a, b);
}

/** Every view: `#routed`'s filter when none is turned down. */
const ANY_VIEW = (): boolean => true;

/** Whether two judgements say the same: the same block (reason and layer) and the same value. */
function sameJudged(a: Judged, b: Judged): boolean {
	if (
		a.block === null || b.block === null
			? a.block !== b.block
			: a.block.reason !== b.block.reason || a.block.by !== b.block.by
	)
		return false;
	return a.runs === null || b.runs === null ? a.runs === b.runs : sameRuns(a.runs, b.runs);
}

/** The judgement of a thing with no live row of the kind asked: gone, whatever the policy. */
const GONE_JUDGED: Judged = { block: { reason: "gone" }, runs: null };

/** No views. */
const NO_VIEWS: ReadonlySet<View> = new Set();

/** No views routed to. */
const NO_ROUTES: ReadonlyMap<View, readonly ThingId[]> = new Map();

/** No depths: nothing read through them. */
const NO_DEPTHS: ReadonlyMap<WorkspaceId, number> = new Map();

/** No things to answer anew. */
const NO_THINGS: readonly ThingId[] = [];

/** No kinds living in a workspace (`ChildPresence`'s `kinds`). */
const NO_KINDS: KindName[] = [];

/** Whether a re-answer asks a view's own answer (the workspace's, with its `makes`) again too, or keeps it. */
type OwnAnswer = "again" | "kept";

/** A `ThingBlocks` watcher: its thing and kind, its observer and what it was told last. */
type JudgedWatch = {
	readonly thing: ThingId;
	readonly kind: KindName;
	readonly observer: FollowObserver<unknown>;
	last: Judged;
};

/**
 * Whether a thing's change changes what a list row shows: its name, view, fixed mark or who keeps it from where (only
 * a kept thing's layer changes once it is made).
 */
function showsOtherwise(before: ThingLine, after: ThingLine): boolean {
	return (
		before.name !== after.name ||
		before.view !== after.view ||
		before.fixed !== after.fixed ||
		before.keptLayer !== after.keptLayer
	);
}

/**
 * Whether `of` selects kind `kind`: every kind, every workspace kind (`lines`: of those registered in `catalog`, what a
 * summary's change reaches; its view takes unregistered ones too), the kinds it names, or those implementing its
 * interface as registered now (a workspace kind implements none: `interfaceOf` answers `""`).
 */
function selectsKind(rows: ViewSpec["rows"], kind: KindName, kinds: Kinds, catalog: MakeCatalog): boolean {
	return (
		rows.kind === "all" ||
		(rows.kind === "lines" && catalog.workspaceKind(kind) !== undefined) ||
		(rows.kind === "kinds" && rows.kinds.includes(kind)) ||
		(rows.kind === "interface" && kinds.interfaceOf(kind) === rows.interface)
	);
}

/**
 * Whether a workspace line's change decides access or what a path row shows: anything the rules or an own answer read,
 * its name and its Opens with (not a maker).
 */
function decidesAccess(before: WorkspaceLine, after: WorkspaceLine): boolean {
	return (
		before.kind !== after.kind ||
		before.name !== after.name ||
		before.view !== after.view ||
		before.opensApp !== after.opensApp ||
		before.parent !== after.parent ||
		before.pathText !== after.pathText ||
		before.showsThings !== after.showsThings ||
		before.private !== after.private
	);
}

function emptyPending(): Pending {
	return {
		workspaces: new Set(),
		refiled: new Set(),
		presence: false,
		elevatedSessions: new Set(),
		docksAll: false,
		renewedParties: new Set(),
		roles: [],
		sessions: new Set(),
		owners: new Set(),
		renamed: new Set(),
		invites: new Set(),
		shown: new Set(),
		persons: new Set(),
		parties: new Set(),
		labels: new Set(),
		active: new Set(),
		judged: new Set(),
		blocks: new Set(),
	};
}

/** The ops that turn `before` into `after`: a thing's answer set, or deleted. */
function opsBetween(before: Answers, after: Answers): Op[] {
	const ops: Op[] = [];
	for (const thing of Object.keys(before)) if (after[thing] === undefined) ops.push(["d", [thing]]);
	for (const [thing, answer] of Object.entries(after)) if (before[thing] !== answer) ops.push(["s", [thing], answer]);
	return ops;
}
