// The World: the things store's tables in memory (Chord's cached tables, `caches.ts`) with the rules computed over them
// and the views that follow them, in the store's object. It replaces the hand-made access index: nothing is loaded or
// forgotten, nothing is read again after a commit; a write tells nothing by hand, the caches' change feed says which
// rows changed. This part answers what a workspace gives a caller (`Gives`, every admission's source) and what a caller
// may do with a group (`GroupAccess`), through the access rules (`access-rules.ts`) over its memos; and it keeps the
// views (`world-views.ts`: the Selections and children lists), the computed lists and `Locate`'s answers
// (`world-rows.ts`, `list-rows.ts`) current, each asker's paths to presence (`presence-paths.ts`: what `Workspace`'s
// inert admission and a children list read) and the workspaces' lines `Workspace.info` follows (`line-infos.ts`). The
// whole pickers are computed lists too (`picker.ts`), asked again by every presence change; the agents never (pages
// read now).
//
// What a workspace ends up with (`WorkspaceAccess`, the rules' rules 1 to 3) is computed from its parent's and its own
// entries (`entries.ts`, five keyed cache reads) and memoized only where it is asked again and again: at a workspace
// with workspaces below it (whose children ask for it) and at one a view watches. Every other one (a session nobody
// holds) is computed when asked and not kept, so memory follows the containers and the views, never the leaves. A
// commit's changed rows drop the memos at and below the workspace they are in, through the memo tree (only the rows
// that decide access: an activity report or a summary drops nothing), and ask the views at and below it, found by key
// (each watched workspace is filed under its ancestors); a renamed thing patches its answer in the views where it is
// available; a person's owner flag or groups ask their views. Nothing walks what a change can't reach. A view told only
// a changed answer, as a new object, and an unchanged thing's answer keeps its object (Chord compares by identity
// first).
//
// The World follows every commit of the store once, with all of the caches it changed (`apply`, the store's
// `self.subscribeCommit`), inside the commit's publication: memos dropped, views asked and told, all in that commit,
// before the write that made it answers. Its one work outside a commit is time: rows its views hold through a time
// window leave when the window ends, on the World's own timer (`world-views.ts`'s queue, `expiries.ts`; the clock comes
// in `WorldSources.clock`). A write's own checks are no question of the World's: they run in the write's commit step
// over the caches through the step (`access-rules.ts`), so nothing here is a queue. The Agents party (`AGENTS`) is an
// asker too: what every session's agents get in a workspace.

import {
	type CachedChange,
	ChordError,
	type CommitChanges,
	type Context,
	type FollowAttachment,
	type FollowObserver,
	type GroupId,
	type JsonValue,
	type KindName,
	type OrderedValueObserver,
	type PartyKey,
	type PersonId,
	reportError,
	type SessionId,
	type TableItem,
	type ThingId,
	type ThingOrWorkspaceId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import {
	AccessRules,
	computeAccess,
	type GroupAccess,
	type MakesBasis,
	partyKeysOf,
	type Who,
} from "./access-rules.ts";
import type { ArchivedSource } from "./archived-lists.ts";
import type { Caches, MemberLine, SwitchLine, ThingLine, WorkspaceLine } from "./caches.ts";
import type { Asker } from "./callers.ts";
import { type Caller, itemPartyKey, namesParty, partyItemKey, partyKey, partyOf, sessionOf } from "./contract.ts";
import { entriesOfRow, personOf } from "./entries.ts";
import type { WorldClock } from "./expiries.ts";
import { FiledBelow } from "./filed-below.ts";
import { addTo, removeFrom } from "./keyed-sets.ts";
import { type LineInfo, LineInfos } from "./line-infos.ts";
import { type ComputedSource, type KeyedSource, type ListReads, rowsSpecOf } from "./list-rows.ts";
import { ListWatches, placed } from "./list-watches.ts";
import { type ArchivedRow, ArchivedRowOrder } from "./lists.ts";
import { locatedOf } from "./located.ts";
import type { Kinds } from "./lookup.ts";
import { type MakeCatalog, type MakeRows, sameCatalog, sameMakeRows } from "./makes.ts";
import type { Mark } from "./marks.ts";
import { type AgentsSource, agentsPage, type PickCursor, type Picked, type PickerSource } from "./picker.ts";
import { thingsPlugin } from "./plugin.ts";
import { type PathAsker, PresencePaths } from "./presence-paths.ts";
import {
	ABOVE_THE_ROOT,
	type Answer,
	countsAt,
	GONE,
	type KindsLookup,
	makeRowsOf,
	NOBODY,
	type OwnHere,
	ownerAnswer,
	ownHere,
	sameAnswer,
	type WorkspaceAccess,
	type WorkspaceEntries,
} from "./rules.ts";
import type { Selection, Viewer, ViewShape, ViewSpec } from "./selection-spec.ts";
import type { SummaryReads } from "./summaries.ts";
import { NO_PARENT } from "./tables.ts";
import { whoMayHead } from "./who-may-lines.ts";
import { type AskedSource, type RowKey, RowsSource, type Shows, sorted, ValueSource } from "./world-rows.ts";
import type { Ref, ViewerState } from "./world-view.ts";
import { type ViewHold, Views } from "./world-views.ts";

/** The views the World builds itself, named as the things plugin's (beside registered Selections, in one map). */
const CHILDREN_VIEW = thingsPlugin.id("children");
const DESCENDANTS_VIEW = thingsPlugin.id("descendants");

/** The telemetry names this module counts under, the things plugin's (target §2, "Names"). */
const WORLD_ATTACHES = thingsPlugin.id("world-attaches");
const WORLD_ARCHIVED = thingsPlugin.id("world-archived");
const PICKER_READS = thingsPlugin.id("picker-reads");
const WORLD_APPLY = thingsPlugin.id("world-apply");
const WORLD_LISTS = thingsPlugin.id("world-lists");
const WORLD_PATCHES = thingsPlugin.id("world-patches");
const WORLD_RENAMES = thingsPlugin.id("world-renames");
const WORLD_ASKS = thingsPlugin.id("world-asks");
const WORLD_GROUP_ASKS = thingsPlugin.id("world-group-asks");
const WORLD_COMPUTES = thingsPlugin.id("world-computes");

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

/** One attached watcher of what a workspace gives an asker (a `Gives`): its observer and the answers last told. */
type View = {
	readonly workspace: WorkspaceId;
	readonly asker: Asker;
	readonly observer: FollowObserver<unknown>;
	last: Answers;
	makes: MakesBasis | undefined;
};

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
	 * Whether what decides presence changed (a line made, moved, gone or changed in what decides access; a member row,
	 * a switch, a person, a group or a group's member): whom a session's agent is named for may have changed.
	 */
	presence: boolean;
	/** The sessions whose line was made, gone or back: an agent row may appear or go in any list of parties. */
	readonly sessions: Set<SessionId>;
	/**
	 * Party keys of the persons who became or stopped being an owner (made or gone as one too): every people list has
	 * owners' rows.
	 */
	readonly owners: Set<PartyKey>;
	readonly renamed: Set<ThingId>;
	/** Things whose fields a list row shows changed (name, view, link count, fixed mark). */
	readonly shown: Set<ThingId>;
	readonly persons: Set<PersonId>;
	readonly parties: Set<PartyKey>;
	/**
	 * The parties whose row a list shows may change with no access changing where it is shown: their label, or (a
	 * person) the groups their Who may line's routes pass. The lists showing them are patched (by key).
	 */
	readonly labels: Set<PartyKey>;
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
	readonly catalog: () => MakeCatalog;
	readonly marks: () => ReadonlyMap<string, TableItem<Mark>>;
	readonly summaries: SummaryReads;
	readonly selections: () => ReadonlyMap<string, TableItem<Selection>>;
	/** Reads an archived fold in a transaction of the store's, calling `started` as its turn on the line comes. */
	readonly archived: (source: ArchivedSource, started: () => void) => Promise<ArchivedRow[]>;
	/** What the views' time windows are measured against, and their timer (`expiries.ts`). */
	readonly clock: WorldClock;
};

/**
 * Which children list a `Workspace` hold asks for: whose children, as whom (a person, a session's agent, or the
 * server).
 */
export type ChildrenSource = { readonly workspace: WorkspaceId; readonly viewer: ChildrenViewer };

/** Whose eyes a children list sees with (see `ChildrenSource`). */
export type ChildrenViewer = PathAsker | { readonly kind: "server" };

/**
 * Which descendants list one screen asks for (`DescendantsList`): below which workspace, as which person, of which
 * workspace kinds.
 */
export type DescendantsSource = {
	readonly workspace: WorkspaceId;
	readonly person: PersonId;
	readonly kinds: readonly KindName[];
};

/** An attached archived list: what it reads, whom it tells, whether it is still held. */
type ArchivedList = {
	readonly source: ArchivedSource;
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
	/** The store attempt's context: what the World's own work after commits runs under. */
	readonly #context: Context;
	/** The grants a kind cannot read, reported once each for this World's life. */
	readonly #reported = new Set<string>();
	readonly #memos = new Map<WorkspaceId, Memo>();
	/** The memoized workspaces by parent: what a change drops below a workspace, by key. */
	readonly #memoKids = new Map<WorkspaceId, Set<WorkspaceId>>();
	/** Each memoized or viewed workspace's own Make rows, kept while they stay equal: what a view's `makes` reuse. */
	readonly #make = new Map<WorkspaceId, MakeRows>();
	readonly #views = new Set<View>();
	readonly #viewsAt = new Map<WorkspaceId, Set<View>>();
	readonly #viewsOf = new Map<string, Set<View>>();
	readonly #groupViews = new Set<GroupView>();
	readonly #groupViewsAt = new Map<string, Set<GroupView>>();
	readonly #groupViewsOf = new Map<string, Set<GroupView>>();
	/**
	 * The computed sources (`world-rows.ts`: the lists' rows, `Locate`'s answers), by workspace and by person: asked
	 * as the `Gives` views are.
	 */
	readonly #lists = new Set<AskedSource>();
	/** What asks the paths to presence and the archived folds again (`list-watches.ts`). */
	readonly #watches = new ListWatches();
	/** The askers' paths to presence held (`presence-paths.ts`): inert holds and children lists read them. */
	readonly #paths: PresencePaths;
	/** The workspaces' lines as `Workspace.info` follows them (`line-infos.ts`). */
	readonly #infos: LineInfos;
	/** The attached archived folds (read from the store). */
	readonly #archived = new Set<ArchivedList>();
	/** Reads an archived fold's rows at the store's turn (`archived-lists.ts`). */
	readonly #readArchived: (source: ArchivedSource, started: () => void) => Promise<ArchivedRow[]>;
	readonly #listsAt = new Map<WorkspaceId, Set<AskedSource>>();
	/** The whole pickers' sources among them (`PickerList`) by purpose: asked again by every presence change. */
	readonly #pickers = new Map<AskedSource, PickerSource["purpose"]>();
	readonly #listsOf = new Map<string, Set<AskedSource>>();
	/** The computed lists showing each party (by its key), and the keys each shows: a label routed by key. */
	readonly #showing = new Map<RowKey, Set<AskedSource>>();
	readonly #shown = new Map<AskedSource, Set<RowKey>>();
	/**
	 * The agent keys each computed list shows (a subset of `#shown`): a session's agent is named only for a reader
	 * present in that session, so a commit that changes presence anywhere re-rows each list's shown agents (keyed).
	 */
	readonly #agentsShown = new Map<AskedSource, Set<RowKey>>();
	/**
	 * The watched workspaces (a view at them, a group view looking at them, a computed source at them) filed under their
	 * ancestors: what a change at a workspace reaches below it, by key.
	 */
	readonly #watchedBelow = new FiledBelow();
	/** The open views (`world-views.ts`), kept current by every commit. */
	readonly views: Views;
	/** The access rules over the caches as adopted, with the memos (`access-rules.ts`). */
	readonly rules: AccessRules;
	/** Pi's id, once read (`pi`). */
	#pi: WorkspaceId | undefined;
	#closed = false;

	/** The World over caches `c`, reading what `sources` give, its own work under `context` (the store attempt's). */
	constructor(
		c: Caches,
		{ kinds, catalog, marks, summaries, selections, archived, clock }: WorldSources,
		context: Context,
	) {
		this.c = c;
		this.#readArchived = archived;
		this.#kinds = kinds;
		this.#makeCatalog = catalog;
		this.#selections = selections;
		this.#context = context;
		this.rules = new AccessRules({
			reads: c,
			kinds,
			catalog: () => this.#catalogNow(),
			accessOf: (workspace) => this.#accessOf(workspace),
			reported: this.#reported,
			context,
		});
		this.#paths = new PresencePaths(this.rules, c, this.#watches, context);
		this.#infos = new LineInfos(c, summaries, context);
		this.views = new Views(
			c,
			{
				c,
				seesLine: (state, line) => this.#seesLine(state, line),
				ownerSeesLink: (state, row, workspace) => this.#ownerSeesLink(state, row, workspace),
				summaries,
				clock,
				// Only a registered leaf kind is a leaf: a workspace of a kind no plugin registers shows what is in it.
				isLeaf: (kind) => this.#catalogNow().workspaceKind(kind)?.leaf === true,
				kindsOf: (rows) => this.#kindsOf(rows),
				selects: (rows, kind) => selectsKind(rows, kind, this.#kinds(), this.#catalogNow()),
				marks,
				isOwner: (person) => this.c.persons.get({ person })?.owner === 1,
				holdPaths: (viewer) => this.#paths.hold(viewer),
				partiesOf: (person) => [
					partyKey({ kind: "person", person }),
					...personOf(this.c, person).groups.map(({ partyKey }) => partyKey),
				],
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
	 * Attaches `observer` to what workspace `at` (`""`: Pi) gives `asker` (a caller, or the Agents party: what every
	 * session's agents get there): answers the answers now, and tells the observer each changed value from then on,
	 * until `detach`. `undefined` once it closed.
	 */
	async attach(at: WorkspaceId, asker: Asker, observer: FollowObserver<unknown>): Promise<Attachment | undefined> {
		if (!this.open) return undefined;
		const workspace = this.#resolved(at);
		const view: View = { workspace, asker, observer, last: NO_ANSWERS, makes: undefined };
		this.#views.add(view);
		if (!this.#watched(workspace)) this.#fileWatched(workspace);
		addTo(this.#viewsAt, workspace, view);
		if (asker.kind === "person") addTo(this.#viewsOf, asker.person, view);
		view.last = this.#answers(view);
		this.#context.telemetry.metrics?.counter(WORLD_ATTACHES).add(1);
		return { value: view.last, detach: () => this.#detach(view) };
	}

	/**
	 * The kinds changed (a plugin loaded, reloaded or removed), the store's snapshot of them installed: every memo is
	 * dropped (its grants' ticks read anew through `tickMapping`), every view and list asked, every Selection's view
	 * resolved again.
	 */
	kindsChanged(): void {
		this.#catalog = undefined;
		this.#memos.clear();
		this.#memoKids.clear();
		for (const view of this.#views) this.#ask(view);
		for (const view of this.#groupViews) this.#askGroup(view, true);
		for (const list of this.#lists) this.#askList(list);
		this.views.redeclared();
	}

	/**
	 * The registered workspace kinds changed (and with them the summaries of `summaries`, the kinds whose summary in use
	 * changed): the make catalog is built again; only when what `makes` and a view's selection read of it
	 * differs (field by field) does it replace the one in use, every view asked and every Selection's view resolved
	 * again with it; else only the views selecting one of `summaries` are.
	 */
	catalogChanged(summaries: readonly KindName[]): void {
		const next = this.#makeCatalog();
		this.#infos.resummarized(summaries);
		if (this.#catalog !== undefined && sameCatalog(this.#catalog, next)) {
			this.views.redeclaredFor(summaries);
			return;
		}
		this.#catalog = next;
		for (const view of this.#views) this.#ask(view);
		// A Who may table's Make columns and cells read the catalog.
		for (const list of this.#lists) this.#askList(list);
		this.views.redeclared();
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
	 * Attaches a descendants list's `observer` to the workspaces at any depth below `source`'s workspace (outside
	 * sessions' leaves) its person is present in, of its kinds, by key (`DescendantsList`): a view the World builds
	 * itself, keyed by its kinds, shared by equal sources.
	 */
	async attachDescendants(
		source: DescendantsSource,
		observer: OrderedValueObserver<Ref>,
	): Promise<ViewHold | undefined> {
		if (!this.open) return undefined;
		const { workspace, person, kinds } = source;
		const frame = { viewer: { kind: "person", person } as const, under: workspace };
		const shape: ViewShape = { rows: { kind: "kinds", kinds: [...kinds] }, depth: "below", sort: [] };
		// Its name keys the view with its kinds, after a `:` and joined by `,`, which no name holds: no registered Selection
		// (a `<package>.<short>`) and no other kind set shares it.
		return this.views.attachBuilt(`${DESCENDANTS_VIEW}:${kinds.join(",")}`, shape, frame, observer, this.#context);
	}

	/**
	 * Attaches `observer` to whether `workspace` (`""`: Pi) is on a path to where `asker` is present (`Workspace`'s inert
	 * admission, `presence-paths.ts`): answers it now, and tells each change in the commit that made it; `undefined`
	 * once closed.
	 */
	async attachOnPath(
		workspace: WorkspaceId,
		asker: PathAsker,
		observer: FollowObserver<unknown>,
	): Promise<FollowAttachment<boolean> | undefined> {
		if (!this.open) return undefined;
		return this.#paths.attach(this.#resolved(workspace), asker, observer);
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
		return this.#infos.attach(this.#resolved(workspace), observer);
	}

	/**
	 * Attaches `observer` to archived fold `source` (`archived-lists.ts`): read at the store's turn now, and again
	 * after the batch of every commit that reaches it (a `self.tx` can't run inside a commit's publication, Chord §10),
	 * told whole; reads queue on the store's line, so they finish in commit order and the last told is the newest.
	 * `undefined` once closed.
	 */
	async attachArchived(
		source: ArchivedSource,
		observer: FollowObserver<unknown>,
	): Promise<FollowAttachment<readonly ArchivedRow[]> | undefined> {
		if (!this.open) return undefined;
		const list: ArchivedList = { source, observer, attached: true, queued: false };
		const unwatch = this.#watches.children({
			workspace: source.workspace,
			person: source.person,
			ask: () => this.#askArchived(list),
		});
		this.#archived.add(list);
		const detach = () => {
			list.attached = false;
			unwatch();
			this.#archived.delete(list);
		};
		try {
			return {
				value: sorted(await this.#readArchived(source, () => this.#started(list)), ArchivedRowOrder),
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

	/** A read of archived list `list` got its turn on the store's line: what is asked from now on needs another. */
	#started(list: ArchivedList): void {
		list.queued = false;
	}

	/** Reads archived list `list` again and tells its rows whole, unless it was let go of meanwhile. */
	async #reread(list: ArchivedList): Promise<void> {
		if (!list.attached) return;
		this.#context.telemetry.metrics?.counter(WORLD_ARCHIVED).add(1);
		try {
			const rows = sorted(await this.#readArchived(list.source, () => this.#started(list)), ArchivedRowOrder);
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
	 * the count of a picker's reads (`things.picker.reads`).
	 */
	listReads(): ListReads {
		return { rules: this.rules, c: this.c, kinds: this.#kinds, pickerRead: this.#pickerRead };
	}

	/** Counts one person, group or session line a picker read (`things.picker.reads`). */
	readonly #pickerRead = (): void => {
		this.#context.telemetry.metrics?.counter(PICKER_READS).add(1);
	};

	/**
	 * A page of the agents a picker offers (`agentsPage`, read now, not live) from `after`; `undefined` once closed.
	 * Each session line read counted (`things.picker.reads`).
	 */
	agents(source: AgentsSource, after: PickCursor | undefined, count: number): Picked | undefined {
		if (!this.open) return undefined;
		return agentsPage(this.listReads(), source, after, count, this.#pickerRead);
	}

	/** The answer `caller` gets for `thing` in `workspace` now (`undefined`: nothing): not live (`Things.answerOf`). */
	answerNow(workspace: WorkspaceId, thing: ThingOrWorkspaceId, caller: Caller): Answer | undefined {
		return this.rules.answer(workspace, thing, caller);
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
		this.#groupAccess(view, this.rules.who(caller));
		this.#groupViews.add(view);
		this.#indexGroupView(view);
		this.#context.telemetry.metrics?.counter(WORLD_ATTACHES).add(1);
		return { value: view.last, detach: () => this.#detachGroup(view) };
	}

	/**
	 * What is held: the memoized workspaces, the views of both kinds and the computed lists attached, the watched
	 * workspaces, the askers whose paths to presence are kept.
	 */
	held(): { readonly memos: number; readonly views: number; readonly watched: number; readonly paths: number } {
		return {
			memos: this.#memos.size,
			views: this.#views.size + this.#groupViews.size + this.#lists.size,
			watched: this.#watchedBelow.size,
			paths: this.#paths.size,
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
		const lists = [...this.#lists];
		this.#lists.clear();
		this.#pickers.clear();
		this.#listsAt.clear();
		this.#listsOf.clear();
		this.#showing.clear();
		this.#shown.clear();
		this.#agentsShown.clear();
		this.#views.clear();
		this.#viewsAt.clear();
		this.#viewsOf.clear();
		this.#groupViews.clear();
		this.#groupViewsAt.clear();
		this.#groupViewsOf.clear();
		this.#watchedBelow.clear();
		this.#memos.clear();
		this.#memoKids.clear();
		for (const observer of observers) observer.end({ kind: "failed", error });
		for (const list of lists) list.end(error);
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
	 * every frame it causes is the commit's. Timed as the World's own work (`things.world.apply`).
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
			else if (before.name !== after.name) pending.labels.add(partyKey({ kind: "agent", session }));
		}
		const things = commit.changes(c.things);
		for (const { before, after } of things) {
			if (before === undefined || after === undefined) continue;
			// A thing's name is the one fact an answer carries that no access row does.
			if (before.name !== after.name) pending.renamed.add(after.thing);
			if (showsOtherwise(before, after)) pending.shown.add(after.thing);
		}
		const links = commit.changes(c.links);
		const members = commit.changes(c.members);
		const switches = commit.changes(c.switches);
		const ticks = commit.changes(c.ticks);
		// A new line of a party (or one gone): where it may be present changed, which its group views follow.
		for (const { before, after } of members) pending.parties.add((after ?? before)!.partyKey);
		// A thing's switch decides where it comes down, nobody's presence (no picker or agent label reads it).
		if (members.length > 0 || switches.some(({ before, after }) => namesParty((after ?? before)!.itemKey)))
			pending.presence = true;
		for (const changes of [links, members, switches, ticks]) this.#rows(pending, changes);
		const groups = commit.changes(c.groups);
		// A group made or gone; its members' own rows tell their persons.
		for (const { before, after } of groups) {
			const row = (after ?? before)!;
			pending.parties.add(partyKey({ kind: "group", group: row.group }));
			pending.labels.add(partyKey({ kind: "group", group: row.group }));
		}
		const persons = commit.changes(c.persons);
		const groupMembers = commit.changes(c.groupMembers);
		for (const { before, after } of persons) {
			const { person } = (after ?? before)!;
			const key = partyKey({ kind: "person", person });
			pending.labels.add(key);
			if ((before?.owner === 1) !== (after?.owner === 1)) pending.owners.add(key);
			// A name decides nobody's access: a renamed person is only a label, patched by key where shown.
			if (before !== undefined && after !== undefined && before.owner === after.owner) continue;
			pending.persons.add(person);
			pending.presence = true;
		}
		if (groups.length > 0 || groupMembers.length > 0) pending.presence = true;
		for (const { before, after } of groupMembers) {
			const { person } = (after ?? before)!;
			pending.persons.add(person);
			pending.labels.add(partyKey({ kind: "person", person }));
		}
		this.#askGives(pending);
		if (!this.#watches.empty) this.#askWatched(lines, members, switches, pending);
		const marks = commit.changes(c.marks);
		this.views.apply({ lines, things, links, members, switches, ticks, marks, groups, persons: pending.persons });
		// The ticks recorded for a kind no plugin registers now (its record's commit landing after its plugin went):
		// what its things are answered by changed, as a kinds change does.
		const kinds = this.#kinds();
		if (
			commit.changes(c.forms).some(({ after }) => after?.ticks !== undefined && kinds.info(after.kind) === undefined)
		)
			this.kindsChanged();
		this.#context.telemetry.metrics?.histogram(WORLD_APPLY).record(performance.now() - started);
	}

	/** `apply`'s part for the paths to presence and the archived folds (`list-watches.ts`). */
	#askWatched(
		lines: readonly CachedChange<WorkspaceLine>[],
		members: readonly CachedChange<MemberLine>[],
		switches: readonly CachedChange<SwitchLine>[],
		pending: Pending,
	): void {
		const parties = new Set<PartyKey>();
		const presence = new Set<WorkspaceId>();
		for (const { before, after } of members) {
			const row = (after ?? before)!;
			parties.add(row.partyKey);
			presence.add(row.workspace);
		}
		for (const { before, after } of switches) {
			const row = (after ?? before)!;
			// A thing's switch decides nobody's presence or roots.
			if (!namesParty(row.itemKey)) continue;
			parties.add(itemPartyKey(row.itemKey));
			presence.add(row.workspace);
		}
		for (const { before, after } of lines)
			if (before !== undefined && after !== undefined && placed(before, after)) presence.add(after.workspace);
		this.#watches.apply(
			{ parties, persons: pending.persons, lines, presence },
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
	 * An archive, a restore or the removal of an archived workspace committed (the store's write, after its commit):
	 * the archived folds of `under` read again (`list-watches.ts`), once with the commit's own ask of them.
	 */
	archivedChanged(under: ReadonlySet<WorkspaceId>): void {
		if (!this.#closed) this.#watches.archived(under);
	}

	/** The party keys person `person`'s lists are filed by: their own and their groups'. */
	#partiesOf(person: PersonId): readonly PartyKey[] {
		return partyKeysOf(this.rules.who({ kind: "person", person }));
	}

	/** `apply`'s part for `Gives` and group views: asks those what the commit changed (`pending`) reaches. */
	#askGives(pending: Pending): void {
		for (const workspace of pending.refiled) if (this.#watched(workspace)) this.#fileWatched(workspace);
		const watched = this.#watchedUnder(pending.workspaces);
		const asked = new Set<View>();
		for (const at of watched) for (const view of this.#viewsAt.get(at) ?? []) asked.add(view);
		for (const person of pending.persons) for (const view of this.#viewsOf.get(person) ?? []) asked.add(view);
		for (const view of asked) this.#ask(view);
		if (pending.renamed.size > 0) this.#renamed(pending.renamed, asked);
		if (this.#groupViews.size > 0) this.#askGroups(pending, watched);
		if (this.#lists.size > 0) this.#askLists(pending, watched);
	}

	/**
	 * Asks again the computed lists `pending` reaches: those at a watched workspace a change reached (`watched`), those
	 * of a person it touched, and those reading groups at and below a workspace whose own groups changed (every one for
	 * owners' groups); then patches by key, in those not asked, what only changed what a row shows: a thing whose shown
	 * fields changed in the lists of things at and below the workspaces linking it, a party's label in the lists
	 * showing it, every shown agent in every list after a presence change (whom an agent is named for), a session
	 * made, gone or back in every list of parties (its agent's row may come or go there), and an owner made, gone or
	 * turned in every list of parties (an owner's row is in every people list).
	 */
	#askLists(pending: Pending, watched: ReadonlySet<WorkspaceId>): void {
		const asked = new Set<AskedSource>();
		// A people picker reads presence only, never the access rows of its own workspace (a thing's switch or tick
		// there): it is asked by a presence change alone, below. The invite groups' one reads the manager check at and
		// above its workspace (ticks there) too.
		for (const at of watched)
			for (const list of this.#listsAt.get(at) ?? []) if (this.#pickers.get(list) !== "people") asked.add(list);
		for (const person of pending.persons) for (const list of this.#listsOf.get(person) ?? []) asked.add(list);
		// A picker offers what is present anywhere the caller sees people, or the groups made: any presence change asks
		// it again (a few hundred person and group lines, keyed checks; pickers are open only while someone picks).
		if (pending.presence) for (const list of this.#pickers.keys()) asked.add(list);
		for (const list of asked) this.#askList(list);
		const patches = new Map<AskedSource, Set<RowKey>>();
		const patch = (list: AskedSource, shows: Shows, key: RowKey) => {
			if (list.shows !== shows || asked.has(list) || !list.patches(key)) return;
			const keys = patches.get(list);
			if (keys === undefined) patches.set(list, new Set([key]));
			else keys.add(key);
		};
		for (const thing of pending.shown) {
			const linking = new Set<WorkspaceId>();
			for (const { workspace } of this.c.links.index("byThing").get(thing).values()) linking.add(workspace);
			for (const at of this.#watchedUnder(linking)) {
				for (const list of this.#listsAt.get(at) ?? []) patch(list, "things", thing);
			}
		}
		const label = (key: PartyKey) => {
			for (const list of this.#showing.get(key) ?? []) patch(list, "parties", key);
		};
		for (const key of pending.labels) label(key);
		// The hidden-names rule reads presence (`presentAt`): any presence change re-rows every shown agent, keyed;
		// correct by construction, no record of which presence a label read.
		if (pending.presence)
			for (const [list, keys] of this.#agentsShown) for (const key of keys) patch(list, "parties", key);
		// A session made, gone or back: its agent may be a row of any list of parties (its member rows stood).
		for (const session of pending.sessions) {
			const key = partyKey({ kind: "agent", session });
			for (const list of this.#lists) patch(list, "parties", key);
		}
		// An owner made, gone, or a person's owner flag turned: an owner's row is in every people list.
		for (const key of pending.owners) for (const list of this.#lists) patch(list, "parties", key);
		for (const [list, keys] of patches) this.#patchList(list, keys);
	}

	/** Asks `list` again (counted: `things.world.lists`), filing the parties it shows anew. */
	#askList(list: AskedSource): void {
		this.#context.telemetry.metrics?.counter(WORLD_LISTS).add(1);
		list.ask(this.#context);
		this.#show(list);
	}

	/** Patches `keys` in `list` (counted: `things.world.patches`), filing anew only whether it shows each of them. */
	#patchList(list: AskedSource, keys: ReadonlySet<RowKey>): void {
		this.#context.telemetry.metrics?.counter(WORLD_PATCHES).add(1);
		list.patch(keys, this.#context);
		// Its holder may have let go of it while told (`detach` inside the observer's call, which forgot what it
		// showed): nothing to file then.
		const shown = this.#shown.get(list);
		if (shown === undefined) return;
		for (const key of keys) {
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
		const keys = new Set<RowKey>(shown);
		const before = this.#shown.get(list) ?? new Set<RowKey>();
		this.#shown.set(list, before);
		for (const key of [...before]) if (!keys.has(key)) this.#hidesKey(list, before, key);
		for (const key of keys) this.#showsKey(list, before, key);
	}

	/** `list` shows party `key` (kept in `shown`, its keys): filed under it, and among its agents for an agent's. */
	#showsKey(list: AskedSource, shown: Set<RowKey>, key: RowKey): void {
		if (shown.has(key)) return;
		shown.add(key);
		addTo(this.#showing, key, list);
		// A key the list shows as a party is a party's key.
		if (partyOf(key as PartyKey).kind === "agent") addTo(this.#agentsShown, list, key);
	}

	/** `list` no longer shows party `key`: unfiled. */
	#hidesKey(list: AskedSource, shown: Set<RowKey>, key: RowKey): void {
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
		const list = this.#fileList(new RowsSource(rowsSpecOf(this.listReads(), source), observer));
		if (source.list === "picker") this.#pickers.set(list, source.purpose);
		const rows = list.start();
		this.#show(list);
		return { value: rows, detach: () => this.#detachList(list) };
	}

	/**
	 * Attaches a keyed value for a caller (`source`: where one target sits, `Locate`; or a Who may table's head) told
	 * through `observer`: answers it now, and tells it again whenever it changes until `detach`; `undefined` once it
	 * closed.
	 */
	async attachValue(
		source: KeyedSource,
		observer: FollowObserver<unknown>,
	): Promise<FollowAttachment<unknown> | undefined> {
		if (!this.open) return undefined;
		const reads = this.listReads();
		const { workspace, asker } = source;
		const spec =
			source.kind === "locate"
				? { compute: (): JsonValue => locatedOf(reads, source), ...targetOf(source) }
				: { compute: (): JsonValue => whoMayHead(reads, source), shows: undefined, keys: [] };
		const value = this.#fileList(new ValueSource({ workspace, asker, ...spec }, observer));
		const answer = value.start();
		this.#show(value);
		return { value: answer, detach: () => this.#detachList(value) };
	}

	/**
	 * Files `source` where commits find it, its workspace watched, before the caller starts it (its first computation
	 * keeps that workspace's result from then on: `#keeps`).
	 */
	#fileList<A extends AskedSource>(source: A): A {
		const { workspace, asker } = source.spec;
		if (!this.#watched(workspace)) this.#fileWatched(workspace);
		this.#lists.add(source);
		addTo(this.#listsAt, workspace, source);
		if (asker.kind === "person") addTo(this.#listsOf, asker.person, source);
		this.#context.telemetry.metrics?.counter(WORLD_ATTACHES).add(1);
		return source;
	}

	/** Stops `list`; its workspace's memo goes with the last watcher unless workspaces below keep it. */
	#detachList(list: AskedSource): void {
		if (!this.#lists.delete(list)) return;
		this.#pickers.delete(list);
		for (const key of this.#shown.get(list) ?? []) removeFrom(this.#showing, key, list);
		this.#shown.delete(list);
		this.#agentsShown.delete(list);
		const { workspace, asker } = list.spec;
		removeFrom(this.#listsAt, workspace, list);
		if (asker.kind === "person") removeFrom(this.#listsOf, asker.person, list);
		if (!this.#watched(workspace)) this.#unfileWatched(workspace);
		if (!this.#keeps(workspace)) this.#forget(workspace);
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
		const workspace = (after ?? before)!.workspace;
		this.#changedAt(pending, workspace);
		if (after === undefined) this.#make.delete(workspace);
		const moved = before === undefined || after === undefined || before.pathText !== after.pathText;
		if (moved) {
			if (this.#watched(workspace)) pending.refiled.add(workspace);
			for (const below of this.#watchedBelow.under(workspace)) pending.refiled.add(below);
		}
		const left = before?.parent;
		if (left !== undefined && left !== after?.parent && !this.#keeps(left)) this.#forget(left);
	}

	/** Changed rows of a table filed by workspace: each drops the memos at and below its workspace. */
	#rows(pending: Pending, changes: readonly CachedChange<{ readonly workspace: WorkspaceId }>[]): void {
		for (const { before, after } of changes) this.#changedAt(pending, (after ?? before)!.workspace);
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

	/** Forgets `workspace`'s memo and Make rows (it no longer meets `#keeps`). */
	#forget(workspace: WorkspaceId): void {
		this.#dropMemo(workspace);
		this.#make.delete(workspace);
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
	 * workspaces linking it that answer for it, its new name read once; each such view patched once, for its own.
	 */
	#renamed(things: ReadonlySet<ThingId>, asked: ReadonlySet<View>): void {
		const renamedIn = new Map<View, ThingId[]>();
		const names = new Map<ThingId, string | undefined>();
		for (const thing of things) {
			const linking = new Set<WorkspaceId>();
			for (const { workspace } of this.c.links.index("byThing").get(thing).values()) linking.add(workspace);
			for (const at of this.#watchedUnder(linking)) {
				for (const view of this.#viewsAt.get(at) ?? []) {
					if (asked.has(view) || view.last[thing] === undefined) continue;
					if (!names.has(thing)) names.set(thing, this.c.things.get({ thing })?.name);
					const renamed = renamedIn.get(view);
					if (renamed === undefined) renamedIn.set(view, [thing]);
					else if (renamed.at(-1) !== thing) renamed.push(thing);
				}
			}
		}
		for (const [view, renamed] of renamedIn) this.#rename(view, renamed, names);
	}

	/** `view`'s answers with each of `things` (each answered for) under its name in `names`; told when one changed. */
	#rename(view: View, things: readonly ThingId[], names: ReadonlyMap<ThingId, string | undefined>): void {
		const before = view.last;
		let after: Record<string, Answer> | undefined;
		for (const thing of things) {
			const answer = before[thing]!;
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
		removeFrom(this.#viewsAt, view.workspace, view);
		if (view.asker.kind === "person") removeFrom(this.#viewsOf, view.asker.person, view);
		if (!this.#watched(view.workspace)) this.#unfileWatched(view.workspace);
		if (!this.#keeps(view.workspace)) this.#forget(view.workspace);
	}

	/** Stops group view `view`. */
	#detachGroup(view: GroupView): void {
		if (!this.#groupViews.delete(view)) return;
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
		for (const { partyKey } of entries?.groups ?? []) keys.add(partyKey);
		view.keys = keys;
		const parties =
			caller.kind === "person" ? [partyKey(caller), ...(entries?.groups ?? []).map(({ partyKey }) => partyKey)] : [];
		view.meetings = parties.length === 0 ? NO_WORKSPACES : this.rules.meetings(parties, target);
		this.#judgeGroup(view, who);
	}

	/**
	 * `view`'s access at its kept meetings: the manager check (an owner for a `people`-managed group; Manage people at
	 * the managing workspace itself for a workspace-managed one; nobody here for one a share, a provider or a plugin
	 * manages) gives `change`; a manager, an owner, a member, or a person the group is present for where they meet and
	 * they see people (`seesPeople`) may `see`. Records where it looked.
	 */
	#judgeGroup(view: GroupView, who: Who): void {
		const looked = new Set<WorkspaceId>();
		view.looked = looked;
		view.last = this.rules.groupAccess(view.group, who, { kind: "meetings", meetings: view.meetings, looked });
	}

	/**
	 * The view's answers now (rule 5): an owner (and the server) every tick for people of each available thing (items
	 * 78, 99), anyone else the answer of their counted parties; the workspace's own thing among them (item 88). The
	 * last answers when nothing differs, and each unchanged thing's answer object kept.
	 */
	#answers(view: View): Answers {
		const rules = this.rules;
		const access = this.#accessOf(view.workspace);
		const who = rules.who(view.asker);
		const counted = who.everything ? NOBODY : rules.counted(access, who);
		const kinds = this.#kinds();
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
			put(thing, rules.thingAnswer(thing, given, depths, who, counted, kinds));
		if (access.own !== undefined)
			put(access.own.workspace, rules.ownAnswer(view.workspace, access, who, counted, view));
		return same && size === Object.keys(last).length ? last : answers;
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

	/** The workspace `workspace` names for `Workspace`'s sources: itself, or Pi for `""` (`useWorkspace()`). */
	#resolved(workspace: WorkspaceId): WorkspaceId {
		return workspace === "" ? this.pi : workspace;
	}

	/** The make catalog in use, built at its first use. */
	#catalogNow(): MakeCatalog {
		this.#catalog ??= this.#makeCatalog();
		return this.#catalog;
	}

	/**
	 * What workspace `workspace` ends up with: from its memo, else computed from its parent's and its entries, memoized where
	 * it is asked again (`#keeps`).
	 */
	#accessOf(workspace: WorkspaceId): WorkspaceAccess {
		const memo = this.#memos.get(workspace);
		if (memo !== undefined) return memo.access;
		const kinds = this.#kinds();
		const computed = computeAccess(
			this.c,
			workspace,
			kinds,
			(parent) => this.#accessOf(parent),
			(entries) => this.#ownHere(workspace, entries, kinds),
			this.#reported,
			this.#context,
		);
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
	 * Whether viewer `state` sees line `line` (a view's admission of a line, rule 4 for one viewer): not under a cut
	 * line; the owner always; anyone else counted there, from the parent's memoized result and the line's own member
	 * and switch rows read by key for the viewer's parties (a leaf builds no entries).
	 */
	#seesLine(state: ViewerState, line: WorkspaceLine): boolean {
		const above = line.parent === NO_PARENT ? ABOVE_THE_ROOT : this.#accessOf(line.parent);
		if (above === GONE) return false;
		if (state.owner) return true;
		const workspace = line.workspace;
		return countsAt(
			above,
			line.showsPeople,
			state.parties,
			state.viewer.kind === "person",
			(party) => this.c.members.get({ workspace, partyKey: party }) !== undefined,
			(party) => this.c.switches.get({ workspace, itemKey: partyItemKey(party) })?.shown,
		);
	}

	/**
	 * Whether owner `state` sees thing `row` at its link in `workspace` (a view's admission of a link): the line is
	 * seen, and (an owner person) a tick of the kind for people is left after what is withheld from their person there;
	 * the server sees every thing at a line it sees (its admission gets every tick).
	 */
	#ownerSeesLink(state: ViewerState, row: ThingLine, workspace: WorkspaceId): boolean {
		if (!state.owner) return false;
		const line = this.c.workspaces.get({ workspace });
		if (line === undefined || !this.#seesLine(state, line)) return false;
		if (state.viewer.kind === "server") return true;
		const kinds = this.#kinds();
		// The owner's route at the link: the rows there withholding from their person (rule 5 for an owner).
		const taken = new Set<string>();
		for (const tick of this.c.ticks.index("at").get(workspace, row.thing).values()) {
			if (tick.gives || tick.partyKey !== state.key) continue;
			for (const entry of entriesOfRow(tick, kinds, this.#reported, this.#context)) taken.add(entry.tick);
		}
		return ownerAnswer(row.kind, kinds, 0, row, taken) !== undefined;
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

	/** Workspace `id`'s own thing from its entries, its Make rows kept when they equal those it had (`#make`). */
	#ownHere(id: WorkspaceId, entries: WorkspaceEntries, kinds: KindsLookup): OwnHere {
		const rows = makeRowsOf(entries.ownTicks);
		const kept = this.#make.get(id);
		if (kept !== undefined && sameMakeRows(kept, rows)) return ownHere(entries, kinds, kept);
		if (this.#keeps(id)) this.#make.set(id, rows);
		return ownHere(entries, kinds, rows);
	}
}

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

/** Whether a thing's change changes what a list row shows: its name, view, link count or fixed mark. */
function showsOtherwise(before: ThingLine, after: ThingLine): boolean {
	return (
		before.name !== after.name ||
		before.view !== after.view ||
		before.linkCount !== after.linkCount ||
		before.fixed !== after.fixed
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

/** Whether a workspace line's change decides access: anything the rules or an own answer read (not `view`, a maker). */
function decidesAccess(before: WorkspaceLine, after: WorkspaceLine): boolean {
	return (
		before.kind !== after.kind ||
		before.name !== after.name ||
		before.parent !== after.parent ||
		before.pathText !== after.pathText ||
		before.showsThings !== after.showsThings ||
		before.showsPeople !== after.showsPeople
	);
}

function emptyPending(): Pending {
	return {
		workspaces: new Set(),
		refiled: new Set(),
		presence: false,
		sessions: new Set(),
		owners: new Set(),
		renamed: new Set(),
		shown: new Set(),
		persons: new Set(),
		parties: new Set(),
		labels: new Set(),
	};
}

/** The ops that turn `before` into `after`: a thing's answer set, or deleted. */
function opsBetween(before: Answers, after: Answers): Op[] {
	const ops: Op[] = [];
	for (const thing of Object.keys(before)) if (after[thing] === undefined) ops.push(["d", [thing]]);
	for (const [thing, answer] of Object.entries(after)) if (before[thing] !== answer) ops.push(["s", [thing], answer]);
	return ops;
}
