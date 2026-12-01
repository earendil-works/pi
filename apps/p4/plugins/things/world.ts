// The World: the things store's tables in memory (Chord's cached tables, `caches.ts`) with the rules computed over them
// and the views that follow them, in the store's object. It replaces the hand-made access index: nothing is loaded or
// forgotten, nothing is read again after a commit; a write tells nothing by hand, the caches' change feed says which
// rows changed. This part answers what a workspace gives a caller (`Gives`, every admission's source), what a caller
// may do with a group (`GroupAccess`), and the checks a write asks in its operation (`Asks`).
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
// Writes run one at a time (`commit`), each followed by the World before it answers, so a caller's next admission sees
// it; a checked write (`commitIf`) asks its check in the same turn of that queue. The feed's listeners drop memos at
// once (inside the commit's publication: a read between the adoption and the flush finds no stale memo); the views are
// asked once the write's transaction resolved (`flush`, timed as the World's own work), or, for a commit outside a
// write, on the next microtask. The Agents party (`AGENTS`) is an asker too: what every session's agents get in a
// workspace.

import {
	type CachedChange,
	ChordError,
	type Context,
	type FollowObserver,
	reportError,
	type TableItem,
} from "@earendil-works/p4/v1";
import type { Caches, ThingLine, WorkspaceLine } from "./caches.ts";
import type { Asker } from "./callers.ts";
import { AGENTS, type Caller, type ManagedBy, partyKey } from "./contract.ts";
import { entriesOf, entriesOfRow, personOf } from "./entries.ts";
import type { Kinds } from "./lookup.ts";
import {
	type MakeCatalog,
	type MakeRows,
	type Makes,
	makesOf,
	NO_GUESTS,
	ownerMakesOf,
	sameCatalog,
	sameMakeRows,
} from "./makes.ts";
import type { Mark } from "./marks.ts";
import {
	ABOVE_THE_ROOT,
	type Answer,
	accessHere,
	agentCounts,
	answerOf,
	type Counted,
	countsAt,
	GONE,
	type KindsLookup,
	makeRowsOf,
	NOBODY,
	type OwnHere,
	ownAnswerOf,
	ownerAnswer,
	ownerOwnAnswer,
	ownHere,
	type PersonEntries,
	personCounts,
	sameAnswer,
	type ThingHere,
	type WorkspaceAccess,
	type WorkspaceEntries,
} from "./rules.ts";
import type { SummaryDeclaration } from "./summary.ts";
import type { AppInfo } from "./workspace.ts";
import type { ViewerState } from "./world-view.ts";
import type { ViewSpec } from "./world-view-spec.ts";
import { Views } from "./world-views.ts";

/** What a workspace gives a caller: each thing with an answer, by thing id. */
export type Answers = Readonly<Record<string, Answer>>;

/**
 * What a check inside a write's operation (`commitIf`) asks: the answer a caller gets for a thing now, whether a thing
 * is available in a workspace at all (not hidden on its way there), what the picker offers, and the group manager
 * check.
 */
export type Asks = {
	answer(workspace: string, thing: string, caller: Caller, context: Context): Answer | undefined;
	available(workspace: string, thing: string, context: Context): boolean;
	offered: Offered;
	/**
	 * Whether `caller` passes group `group`'s manager check now (target §10; the group view's `change`, not live): the
	 * server always; Manage people at the managing workspace itself for a workspace-managed group; an owner for one
	 * `people` manage; nobody here for a share's, a provider's or a plugin's. False for a group that doesn't exist.
	 */
	mayChange(group: string, caller: Caller, context: Context): boolean;
};

/**
 * What the picker offers `caller` (decision 106): the party keys present in `workspace` (if any) and in each of
 * `candidates` where the caller counts as present, persons hidden there left out.
 */
export type Offered = (
	workspace: string | undefined,
	candidates: Iterable<string>,
	caller: Caller,
	context: Context,
) => ReadonlySet<string>;

/**
 * What a caller may do with a group (`Group`'s admission, target §10): change its members (the manager check), see its
 * info and members (a manager, an owner, a member, or one it is present for: the group presence), or nothing.
 */
export type GroupAccess = "change" | "see" | "none";

/** An attached group view: the caller's access to the group now, and how to stop. */
export type GroupAttachment = { readonly value: GroupAccess; detach(): void };

/** An attached watcher: the answers now, and how to stop. */
export type Attachment = { readonly value: Answers; detach(): void };

/** A workspace's memo: what it ends up with, and its parent (the memos form a tree, closed upwards). */
type Memo = {
	readonly access: WorkspaceAccess;
	readonly parent: string;
};

/**
 * Who asks, as the World reads them once per question: the asker, a person's entries (two keyed reads per group, made
 * once per question), whether they get everything (an owner, the server), and a person's party key (whose withheld
 * rows take an owner's route too).
 */
type Who = {
	readonly asker: Asker;
	readonly entries: PersonEntries | undefined;
	readonly everything: boolean;
	readonly personKey: string | undefined;
};

/**
 * What a view's `makes` were computed from: its workspace's own Make rows, the caller's counted parties there and the
 * catalog. While all three stand (by identity, the parties name by name), its `makes` are reused, never computed again.
 */
type MakesBasis = {
	readonly make: MakeRows;
	readonly counted: Counted;
	readonly catalog: MakeCatalog;
	readonly makes: Makes;
};

/** One attached watcher of what a workspace gives an asker (a `Gives`): its observer and the answers last told. */
type View = {
	readonly workspace: string;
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
	readonly group: string;
	readonly caller: Caller;
	readonly observer: FollowObserver<unknown>;
	looked: ReadonlySet<string>;
	keys: ReadonlySet<string>;
	meetings: ReadonlySet<string>;
	last: GroupAccess;
};

/** One op of a followed value's change (Chord's delta op; its module is not part of the API). */
type Op = Extract<Parameters<FollowObserver<unknown>["advance"]>[0], { readonly kind: "value" }>["ops"][number];

/**
 * What the commits since the last flush changed that decides access: workspaces, things renamed, persons, parties; and
 * the watched workspaces whose line or an ancestor's was made or moved (filed again once, from their final path).
 */
type Pending = {
	readonly workspaces: Set<string>;
	readonly refiled: Set<string>;
	readonly renamed: Set<string>;
	readonly persons: Set<string>;
	readonly parties: Set<string>;
	all: boolean;
};

const NO_ANSWERS: Answers = {};
const NO_STRINGS: ReadonlySet<string> = new Set();

/** The Agents party as the rules count it everywhere (target §11): itself, no named party, under the Agents veto. */
const THE_AGENTS: Counted = { parties: [AGENTS], named: undefined, guests: false, agent: true };

/**
 * What a World reads besides its caches, now: the kinds, the Make catalog, the declared marks, and each kind's summary
 * in use (the store's, `summaries-in-use.ts`).
 */
export type WorldSources = {
	readonly kinds: () => Kinds;
	readonly catalog: () => MakeCatalog;
	readonly marks: () => ReadonlyMap<string, TableItem<Mark>>;
	readonly summaries: (kind: string) => SummaryDeclaration | undefined;
};

/** The World of one store object: `attach` for `Gives`, `commit` for the store's writes. */
export class World {
	readonly c: Caches;
	readonly #kinds: () => Kinds;
	/** Builds the make catalog from the kinds and workspace kinds now (`catalogChanged`, `kindsChanged`). */
	readonly #makeCatalog: () => MakeCatalog;
	#catalog: MakeCatalog | undefined;
	/** The store attempt's context: what the World's own work after commits runs under. */
	readonly #context: Context;
	/** The grants a kind cannot read, reported once each for this World's life. */
	readonly #reported = new Set<string>();
	readonly #memos = new Map<string, Memo>();
	/** The memoized workspaces by parent: what a change drops below a workspace, by key. */
	readonly #memoKids = new Map<string, Set<string>>();
	/** Each memoized or viewed workspace's own Make rows, kept while they stay equal: what a view's `makes` reuse. */
	readonly #make = new Map<string, MakeRows>();
	readonly #views = new Set<View>();
	readonly #viewsAt = new Map<string, Set<View>>();
	readonly #viewsOf = new Map<string, Set<View>>();
	readonly #groupViews = new Set<GroupView>();
	readonly #groupViewsAt = new Map<string, Set<GroupView>>();
	readonly #groupViewsOf = new Map<string, Set<GroupView>>();
	/**
	 * The watched workspaces (a view at them, or a group view looking at them) by each of their ancestors: what a
	 * change at a workspace reaches below it, by key; and the ancestors each was filed under.
	 */
	readonly #watchedBelow = new Map<string, Set<string>>();
	readonly #ancestorsOf = new Map<string, readonly string[]>();
	#pending: Pending = emptyPending();
	#flushing = false;
	/** The open views (`world-views.ts`), kept current by every flush. */
	readonly views: Views;
	/** While a write's transaction runs: its feed is flushed once the transaction resolved, timed as the flush. */
	#inCommit = false;
	#queue: Promise<unknown> = Promise.resolve();
	#closed = false;
	readonly #unsubscribe: (() => void)[] = [];

	/** The World over caches `c`, reading what `reads` gives, its own work under `context` (the store attempt's). */
	constructor(c: Caches, { kinds, catalog, marks, summaries }: WorldSources, context: Context) {
		this.c = c;
		this.#kinds = kinds;
		this.#makeCatalog = catalog;
		this.#context = context;
		this.views = new Views(
			c,
			{
				c,
				seesLine: (state, line) => this.#seesLine(state, line),
				ownerSeesLink: (state, row, workspace) => this.#ownerSeesLink(state, row, workspace),
				summaryOf: summaries,
				// Only a registered leaf kind is a leaf: a workspace of a kind no plugin registers shows what is in it.
				isLeaf: (kind) => this.#catalogNow().workspaceKind(kind)?.leaf === true,
				kindsOf: (of) => this.#kindsOf(of),
				marks,
				isOwner: (person) => this.c.persons.get({ person })?.owner === 1,
				partiesOf: (person) => [
					partyKey({ kind: "person", person }),
					...personOf(this.c, person).groups.map(({ party }) => party),
				],
			},
			context,
		);
		this.#unsubscribe.push(
			c.workspaces.subscribe((changes) => {
				for (const { before, after } of changes) this.#line(before, after);
			}),
			c.things.subscribe((changes) => {
				for (const { before, after } of changes) {
					// A thing's name is the one fact an answer carries that no access row does.
					if (before !== undefined && after !== undefined && before.name !== after.name) {
						this.#pending.renamed.add(after.thing);
					}
				}
				this.#schedule();
			}),
			c.links.subscribe((changes) => this.#rows(changes)),
			c.members.subscribe((changes) => {
				// A new line of a party (or one gone): where it may be present changed, which its group views follow.
				for (const { before, after } of changes) this.#pending.parties.add((after ?? before)!.partyKey);
				this.#rows(changes);
			}),
			c.switches.subscribe((changes) => this.#rows(changes)),
			c.ticks.subscribe((changes) => this.#rows(changes)),
			c.persons.subscribe((changes) => {
				for (const { before, after } of changes) this.#pending.persons.add((after ?? before)!.person);
				this.#schedule();
			}),
			c.groups.subscribe((changes) => {
				// A group made or gone; its members' own rows tell their persons (the groupMembers feed).
				for (const { before, after } of changes) {
					this.#pending.parties.add(partyKey({ kind: "group", group: (after ?? before)!.group }));
				}
				this.#schedule();
			}),
			c.groupMembers.subscribe((changes) => {
				for (const { before, after } of changes) this.#pending.persons.add((after ?? before)!.person);
				this.#schedule();
			}),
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
	 * Attaches `observer` to what `workspace` gives `asker` (a caller, or the Agents party: what every session's agents
	 * get there): answers the answers now, and tells the observer each changed value from then on, until `detach`.
	 * `undefined` once it closed.
	 */
	async attach(
		workspace: string,
		asker: Asker,
		observer: FollowObserver<unknown>,
		context: Context,
	): Promise<Attachment | undefined> {
		if (!this.open) return undefined;
		const view: View = { workspace, asker, observer, last: NO_ANSWERS, makes: undefined };
		this.#views.add(view);
		if (!this.#watched(workspace)) this.#fileWatched(workspace);
		addTo(this.#viewsAt, workspace, view);
		if (asker.kind === "person") addTo(this.#viewsOf, asker.person, view);
		view.last = this.#answers(view, context);
		this.#context.telemetry.metrics?.counter("things.world.attaches").add(1);
		return { value: view.last, detach: () => this.#detach(view) };
	}

	/**
	 * Runs `transaction`, one commit of the store, one at a time with every other write, then follows it (the views
	 * its changed rows concern are asked) once the transaction resolved, before it answers. Its wait in the queue, the
	 * transaction (its commit and the caches' adoption) and the World's work after it are timed apart
	 * (`things.store.wait`, `things.store.commit`, `things.world.flush`).
	 */
	commit<R>(transaction: () => Promise<R>): Promise<R> {
		const queued = performance.now();
		return this.#run(() => this.#committed(transaction, queued));
	}

	/**
	 * `transaction` as `commit` runs it, if `allowed` (asked first, in the same turn of the queue: what it reads through
	 * `asks` cannot change before the write); else what `refused` answers or throws.
	 */
	commitIf<R>(allowed: (asks: Asks) => Promise<boolean>, transaction: () => Promise<R>, refused: () => R): Promise<R> {
		return this.#run(async () => {
			const asks: Asks = {
				offered: (workspace, candidates, caller, context) => this.offered(workspace, candidates, caller, context),
				answer: (workspace, thing, caller, context) => this.answerNow(workspace, thing, caller, context),
				available: (workspace, thing, context) => this.#accessOf(workspace, context).things.has(thing),
				mayChange: (group, caller, context) => {
					if (caller.kind === "server") return true;
					const managedBy = this.c.groups.get({ group })?.managedBy;
					return managedBy !== undefined && this.#manages(managedBy, this.#who(caller), new Set(), context);
				},
			};
			if (!(await allowed(asks))) return refused();
			return this.#committed(transaction, performance.now());
		});
	}

	/** `commit`'s work, inside the queue (`queued`: when it was asked for). */
	async #committed<R>(transaction: () => Promise<R>, queued: number): Promise<R> {
		const started = performance.now();
		const metrics = this.#context.telemetry.metrics;
		metrics?.histogram("things.store.wait").record(started - queued);
		this.#inCommit = true;
		try {
			return await transaction();
		} finally {
			this.#inCommit = false;
			metrics?.histogram("things.store.commit").record(performance.now() - started);
			const flushing = performance.now();
			this.flush();
			metrics?.histogram("things.world.flush").record(performance.now() - flushing);
		}
	}

	/**
	 * The kinds changed (a plugin loaded, reloaded or removed): `install` puts the new kinds in place, inside the
	 * queue, so every write runs with one snapshot of them; then every memo is dropped (its grants' ticks read anew
	 * through `tickMapping`) and every view asked.
	 */
	kindsChanged(install: () => void): Promise<void> {
		return this.#run(async () => {
			install();
			this.#catalog = undefined;
			this.#pending.all = true;
			this.flush();
			this.views.redeclared();
		});
	}

	/**
	 * The registered workspace kinds changed: the make catalog is built again, in the queue; only when what `makes` and
	 * `info.app` read of it differs (field by field) does it replace the one in use and every view is asked.
	 */
	catalogChanged(): Promise<void> {
		return this.#run(async () => {
			const next = this.#makeCatalog();
			// What a list view selects reads every registered workspace kind: re-resolved at any change.
			this.views.redeclared();
			if (this.#catalog !== undefined && sameCatalog(this.#catalog, next)) return;
			this.#catalog = next;
			for (const view of this.#views) this.#ask(view);
		});
	}

	/** The answer `caller` gets for `thing` in `workspace` now (`undefined`: nothing): not live (`Things.answerOf`). */
	answerNow(workspace: string, thing: string, caller: Caller, context: Context): Answer | undefined {
		const access = this.#accessOf(workspace, context);
		const who = this.#who(caller);
		const counted = who.everything ? NOBODY : this.#counted(access, who);
		if (access.own?.id === thing) return this.#ownAnswer(workspace, access, who, counted, context);
		const given = access.things.get(thing);
		if (given === undefined) return undefined;
		return this.#thingAnswer(thing, given, this.#depths(workspace), who, counted, this.#kinds());
	}

	/** What the picker offers `caller` (`Offered`), now: not live. */
	offered(
		workspace: string | undefined,
		candidates: Iterable<string>,
		caller: Caller,
		context: Context,
	): ReadonlySet<string> {
		const who = this.#who(caller);
		const parties = new Set<string>();
		const add = (access: WorkspaceAccess) => {
			for (const party of access.present) if (!access.hidden.has(party)) parties.add(party);
		};
		if (workspace !== undefined) add(this.#accessOf(workspace, context));
		for (const at of candidates) {
			const access = this.#accessOf(at, context);
			if (this.#counted(access, who) !== NOBODY) add(access);
		}
		return parties;
	}

	/**
	 * Attaches `observer` to what `caller` may do with group `group` (`GroupAccess`): answers it now, and tells each
	 * change from then on until `detach`; `undefined` once closed.
	 */
	async attachGroup(
		group: string,
		caller: Caller,
		observer: FollowObserver<unknown>,
		context: Context,
	): Promise<GroupAttachment | undefined> {
		if (!this.open) return undefined;
		const view: GroupView = {
			group,
			caller,
			observer,
			looked: NO_STRINGS,
			keys: NO_STRINGS,
			meetings: NO_STRINGS,
			last: "none",
		};
		this.#groupAccess(view, this.#who(caller), context);
		this.#groupViews.add(view);
		this.#indexGroupView(view);
		this.#context.telemetry.metrics?.counter("things.world.attaches").add(1);
		return { value: view.last, detach: () => this.#detachGroup(view) };
	}

	/** What is held: the memoized workspaces, the views of both kinds attached, the watched workspaces. */
	held(): { readonly memos: number; readonly views: number; readonly watched: number } {
		return {
			memos: this.#memos.size,
			views: this.#views.size + this.#groupViews.size,
			watched: this.#ancestorsOf.size,
		};
	}

	/**
	 * The store object ended: no later commit reaches this World, so every observer is ended `failed` (its `Gives`
	 * attaches again to the World of the store's next attempt) and nothing more is attached.
	 */
	close(): void {
		this.#closed = true;
		for (const unsubscribe of this.#unsubscribe) unsubscribe();
		const error = new ChordError({ code: "unavailable", message: "things: the World closed" });
		const observers = [...this.#views, ...this.#groupViews].map(({ observer }) => observer);
		this.#views.clear();
		this.#viewsAt.clear();
		this.#viewsOf.clear();
		this.#groupViews.clear();
		this.#groupViewsAt.clear();
		this.#groupViewsOf.clear();
		this.#watchedBelow.clear();
		this.#ancestorsOf.clear();
		this.#memos.clear();
		this.#memoKids.clear();
		for (const observer of observers) observer.end({ kind: "failed", error });
		this.views.closeAll();
	}

	/**
	 * Asks the views the changes since the last flush concern, each told only a changed value; nothing when nothing
	 * that decides access changed. Called once a write's transaction resolved, and on the next microtask after a feed
	 * outside a write (a store transaction of a job's, which still reaches its views).
	 */
	flush(): void {
		this.#flushGives();
		this.views.flush();
	}

	/** `flush`'s part for `Gives` and group views. */
	#flushGives(): void {
		const pending = this.#pending;
		this.#pending = emptyPending();
		if (this.#closed) return;
		for (const workspace of pending.refiled) if (this.#watched(workspace)) this.#fileWatched(workspace);
		if (pending.all) {
			this.#memos.clear();
			this.#memoKids.clear();
			for (const view of this.#views) this.#ask(view);
			for (const view of this.#groupViews) this.#askGroup(view, true);
			return;
		}
		const watched = this.#watchedUnder(pending.workspaces);
		const asked = new Set<View>();
		for (const at of watched) for (const view of this.#viewsAt.get(at) ?? []) asked.add(view);
		for (const person of pending.persons) for (const view of this.#viewsOf.get(person) ?? []) asked.add(view);
		for (const view of asked) this.#ask(view);
		if (pending.renamed.size > 0) this.#renamed(pending.renamed, asked);
		if (this.#groupViews.size > 0) this.#askGroups(pending, watched);
	}

	/** Runs `operation` after every one queued before it. */
	#run<T>(operation: () => Promise<T>): Promise<T> {
		const run = this.#queue.then(operation);
		this.#queue = run.then(
			() => undefined,
			() => undefined,
		);
		return run;
	}

	/**
	 * A changed workspace line: a change of what decides access drops the memos at and below it; a line made, moved or
	 * gone marks the watched workspaces at and below it to be filed under their ancestors again at the flush (once each,
	 * from their final path, however many of their lines a commit restores; a gone one under none, its watch kept for
	 * its return); a parent left without workspaces below it and unwatched forgets its memo.
	 */
	#line(before: WorkspaceLine | undefined, after: WorkspaceLine | undefined): void {
		if (before !== undefined && after !== undefined && !decidesAccess(before, after)) return;
		const workspace = (after ?? before)!.workspace;
		this.#changedAt(workspace);
		if (after === undefined) this.#make.delete(workspace);
		const moved = before === undefined || after === undefined || before.pathText !== after.pathText;
		if (moved) {
			if (this.#watched(workspace)) this.#pending.refiled.add(workspace);
			for (const below of this.#watchedBelow.get(workspace) ?? []) this.#pending.refiled.add(below);
		}
		const left = before?.parent;
		if (left !== undefined && left !== after?.parent && !this.#keeps(left)) this.#forget(left);
	}

	/** Changed rows of a table filed by workspace: each drops the memos at and below its workspace. */
	#rows(changes: readonly CachedChange<{ readonly workspace: string }>[]): void {
		for (const { before, after } of changes) this.#changedAt((after ?? before)!.workspace);
	}

	/**
	 * Something that decides access changed at `workspace`: its memo and the memos below it dropped (through the memo
	 * tree, by key), at every change: a read between two publications before the flush (a write's own check between its
	 * transactions) memoizes it again.
	 */
	#changedAt(workspace: string): void {
		this.#pending.workspaces.add(workspace);
		this.#dropMemo(workspace);
		this.#schedule();
	}

	/** Drops `workspace`'s memo and every memo below it (the memo tree). */
	#dropMemo(workspace: string): void {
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
	#forget(workspace: string): void {
		this.#dropMemo(workspace);
		this.#make.delete(workspace);
	}

	/** A flush on the next microtask, unless one is due or a write's transaction runs (its own flush follows it). */
	#schedule(): void {
		if (this.#flushing || this.#inCommit) return;
		this.#flushing = true;
		queueMicrotask(() => {
			this.#flushing = false;
			this.flush();
		});
	}

	/** Whether `workspace` is watched: a view at it, or a group view looking at it. */
	#watched(workspace: string): boolean {
		return this.#viewsAt.has(workspace) || this.#groupViewsAt.has(workspace);
	}

	/**
	 * Files watched `workspace` under its ancestors (again: its line made, moved or gone), from its line's path text: a
	 * workspace without a line under none.
	 */
	#fileWatched(workspace: string): void {
		this.#unfileWatched(workspace);
		const line = this.c.workspaces.get({ workspace });
		// A path text is the ids from the root down, each with a `/`: itself last, its last part empty.
		const ancestors = line === undefined ? [] : line.pathText.split("/").slice(0, -2);
		for (const at of ancestors) addTo(this.#watchedBelow, at, workspace);
		this.#ancestorsOf.set(workspace, ancestors);
	}

	/** Takes `workspace` out of its ancestors' files (no longer watched). */
	#unfileWatched(workspace: string): void {
		for (const at of this.#ancestorsOf.get(workspace) ?? []) removeFrom(this.#watchedBelow, at, workspace);
		this.#ancestorsOf.delete(workspace);
	}

	/** The watched workspaces at and below each of `changed`, by key. */
	#watchedUnder(changed: ReadonlySet<string>): ReadonlySet<string> {
		if (changed.size === 0) return NO_STRINGS;
		const watched = new Set<string>();
		for (const workspace of changed) {
			if (this.#watched(workspace)) watched.add(workspace);
			for (const below of this.#watchedBelow.get(workspace) ?? []) watched.add(below);
		}
		return watched;
	}

	/**
	 * Renamed things (no access changed by it): each routed by key to the views not asked already at and below the
	 * workspaces linking it that answer for it, its new name read once; each such view patched once, for its own.
	 */
	#renamed(things: ReadonlySet<string>, asked: ReadonlySet<View>): void {
		const renamedIn = new Map<View, string[]>();
		const names = new Map<string, string | undefined>();
		for (const thing of things) {
			const linking = new Set<string>();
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
	#rename(view: View, things: readonly string[], names: ReadonlyMap<string, string | undefined>): void {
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
		this.#context.telemetry.metrics?.counter("things.world.renames").add(1);
		this.#tell(view, after);
	}

	/** Asks `view` again: tells its observer the answers when they changed. */
	#ask(view: View): void {
		if (!this.#views.has(view)) return;
		this.#context.telemetry.metrics?.counter("things.world.asks").add(1);
		const after = this.#answers(view, this.#context);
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
	#askGroups(pending: Pending, watched: ReadonlySet<string>): void {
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
		this.#context.telemetry.metrics?.counter("things.world.group_asks").add(1);
		const before = view.last;
		this.#unindexGroupView(view);
		const who = this.#who(view.caller);
		if (anew) this.#groupAccess(view, who, this.#context);
		else this.#judge(view, who, this.#context);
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
	 * What `view`'s caller (`who`) may do with its group now (target §10), where they meet found anew (`meetings`: keyed
	 * reads of their lines), then judged (`#judge`).
	 */
	#groupAccess(view: GroupView, who: Who, context: Context): void {
		const target = partyKey({ kind: "group", group: view.group });
		const { caller } = view;
		const { entries } = who;
		const keys = new Set([target]);
		if (caller.kind !== "server") keys.add(partyKey(caller));
		if (caller.kind === "person") keys.add(caller.person);
		for (const { party } of entries?.groups ?? []) keys.add(party);
		view.keys = keys;
		const parties =
			caller.kind === "person" ? [partyKey(caller), ...(entries?.groups ?? []).map(({ party }) => party)] : [];
		view.meetings = parties.length === 0 ? NO_STRINGS : this.meetings(parties, target);
		this.#judge(view, who, context);
	}

	/**
	 * `view`'s access at its kept meetings: the manager check (an owner for a `people`-managed group; Manage people at
	 * the managing workspace itself for a workspace-managed one; nobody here for one a share, a provider or a plugin
	 * manages) gives `change`; a manager, an owner, a member, or a person the group is present for where they meet may
	 * `see`. Records where it looked.
	 */
	#judge(view: GroupView, who: Who, context: Context): void {
		const { group, caller } = view;
		const target = partyKey({ kind: "group", group });
		const looked = new Set<string>();
		view.looked = looked;
		view.last = "none";
		const managedBy = this.c.groups.get({ group })?.managedBy;
		if (managedBy === undefined || caller.kind === "server") return;
		if (this.#manages(managedBy, who, looked, context)) {
			view.last = "change";
			return;
		}
		const entries = who.entries;
		if (entries === undefined) return;
		if (entries.owner || entries.groups.some(({ party }) => party === target)) {
			view.last = "see";
			return;
		}
		for (const at of view.meetings) {
			const access = this.#accessOf(at, context);
			if (access.present.has(target) && this.#counted(access, who) !== NOBODY) {
				looked.add(at);
				view.last = "see";
				return;
			}
		}
		for (const at of view.meetings) looked.add(at);
	}

	/**
	 * Where the party with key `party` can be present for a caller whose parties have keys `keys`: for each workspace a
	 * party of the caller's is put in and each the party is put in, on one line, the deeper of the two. A party is
	 * present below where it is put in only where it is present all the way down, and so is the caller; so if they meet
	 * anywhere below that workspace, they meet there too. Keyed reads of their member rows and lines.
	 */
	meetings(keys: readonly string[], party: string): ReadonlySet<string> {
		const roots = this.#linesOf(keys);
		const entries = this.#linesOf([party]);
		const meets = new Set<string>();
		for (const root of roots) {
			for (const entry of entries) {
				if (entry.pathText.startsWith(root.pathText)) meets.add(entry.workspace);
				else if (root.pathText.startsWith(entry.pathText)) meets.add(root.workspace);
			}
		}
		return meets;
	}

	/** The lines of the workspaces the parties with keys `keys` are put in (gone ones left out). */
	#linesOf(keys: readonly string[]): WorkspaceLine[] {
		const lines: WorkspaceLine[] = [];
		for (const key of keys) {
			for (const { workspace } of this.c.members.index("byParty").get(key).values()) {
				const line = this.c.workspaces.get({ workspace });
				if (line !== undefined) lines.push(line);
			}
		}
		return lines;
	}

	/**
	 * The manager check (target §10): for a workspace-managed group, Manage people at the managing workspace itself;
	 * for one `people` manage, an owner; for a share's, a provider's or a plugin's, nobody here. Notes where it looked.
	 */
	#manages(managedBy: ManagedBy, who: Who, looked: Set<string>, context: Context): boolean {
		switch (managedBy.kind) {
			case "workspace": {
				looked.add(managedBy.workspace);
				const access = this.#accessOf(managedBy.workspace, context);
				const counted = who.everything ? NOBODY : this.#counted(access, who);
				const own =
					access.own === undefined
						? undefined
						: this.#ownAnswer(managedBy.workspace, access, who, counted, context);
				return own?.ticks.includes("managePeople") === true;
			}
			case "people":
				return who.entries?.owner === true;
			default:
				return false;
		}
	}

	/**
	 * The answer for `thing`, available as `given` in a workspace whose ancestors are at `depths`: an owner's (and the
	 * server's) every tick for people, less what is withheld from the owner's person, anyone else's what `counted`
	 * gives; its name from the cache.
	 */
	#thingAnswer(
		thing: string,
		given: ThingHere,
		depths: ReadonlyMap<string, number>,
		who: Who,
		counted: Counted,
		kinds: KindsLookup,
	): Answer | undefined {
		const depth = depths.get(given.at) ?? 0;
		const row = this.c.things.get({ thing });
		// A link's thing is there in the same commit (the store writes both); a thing gone is answered for by nobody.
		if (row === undefined) return undefined;
		if (!who.everything) return answerOf(given, counted, kinds, depth, row);
		const taken = who.personKey === undefined ? undefined : given.takenFromNamed.get(who.personKey);
		return ownerAnswer(given.kind, kinds, depth, row, taken);
	}

	/** How far above `workspace` each of its ancestors is: itself 0, its parent 1, ... */
	#depths(workspace: string): ReadonlyMap<string, number> {
		const depths = new Map<string, number>();
		for (
			let at = workspace, depth = 0;
			at !== "";
			at = this.c.workspaces.get({ workspace: at })?.parent ?? "", depth++
		) {
			depths.set(at, depth);
		}
		return depths;
	}

	/**
	 * The view's answers now (rule 5): an owner (and the server) every tick for people of each available thing (items
	 * 78, 99), anyone else the answer of their counted parties; the workspace's own thing among them (item 88). The
	 * last answers when nothing differs, and each unchanged thing's answer object kept.
	 */
	#answers(view: View, context: Context): Answers {
		const access = this.#accessOf(view.workspace, context);
		const who = this.#who(view.asker);
		const counted = who.everything ? NOBODY : this.#counted(access, who);
		const kinds = this.#kinds();
		const last = view.last;
		const answers: Record<string, Answer> = {};
		const depths = this.#depths(view.workspace);
		let same = true;
		let size = 0;
		const put = (thing: string, answer: Answer | undefined) => {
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
			put(thing, this.#thingAnswer(thing, given, depths, who, counted, kinds));
		if (access.own !== undefined)
			put(access.own.id, this.#ownAnswer(view.workspace, access, who, counted, context, view));
		return same && size === Object.keys(last).length ? last : answers;
	}

	/**
	 * The answer `who` gets on workspace `workspace`'s own thing (its `access`'s), `counted` there: an owner's and the
	 * server's every workspace tick (less the owner's withheld ones but Manage ticks), anyone else's as their parties
	 * give it, present or not let in; with the workspaces above it they are present in (item 96), what they may make
	 * there (reused from `view`'s last while its basis stands), whether it is archived, and the app it inherits.
	 */
	#ownAnswer(
		workspace: string,
		access: WorkspaceAccess,
		who: Who,
		counted: Counted,
		context: Context,
		view?: View,
	): Answer | undefined {
		const own = access.own!;
		const kinds = this.#kinds();
		const line = this.c.workspaces.get({ workspace })!;
		const catalog = this.#catalogNow();
		const guests = catalog.workspaceKind(line.kind)?.guests ?? NO_GUESTS;
		const taken = who.personKey === undefined ? undefined : own.takenFromNamed.get(who.personKey);
		const answer = who.everything
			? ownerOwnAnswer(own.kind, kinds, line, taken)
			: ownAnswerOf(own, counted, kinds, guests, line);
		if (answer === undefined) return undefined;
		const makes = who.everything
			? ownerMakesOf(
					catalog,
					line.kind,
					who.personKey === undefined ? undefined : own.make.withheld.get(who.personKey),
				)
			: this.#makes(own, who, counted, line.kind, catalog, guests, view);
		const above: string[] = [];
		const path: PathStep[] = [{ id: workspace, kind: line.kind, present: true }];
		for (let at = line.parent; at !== ""; ) {
			const up = this.c.workspaces.get({ workspace: at })!;
			const present = who.everything || this.#counted(this.#accessOf(at, context), who).parties.length > 0;
			if (present) above.push(at);
			path.push({ id: at, kind: up.kind, present });
			at = up.parent;
		}
		return { ...answer, above, makes, archived: access.archived, app: appOf(path, catalog) };
	}

	/**
	 * What `who`, counted as `counted` in a workspace of workspace kind `here` with own thing `own`, may make there:
	 * `view`'s last while its basis (its own Make rows, those parties, that catalog) stands, else computed and kept as
	 * the view's (a one-shot question computes it).
	 */
	#makes(
		own: OwnHere,
		who: Who,
		counted: Counted,
		here: string,
		catalog: MakeCatalog,
		guests: readonly string[],
		view: View | undefined,
	): Makes {
		const basis = view?.makes;
		if (
			basis !== undefined &&
			basis.make === own.make &&
			basis.catalog === catalog &&
			sameCounted(basis.counted, counted)
		) {
			return basis.makes;
		}
		const maker = who.asker.kind === "agent" || who.asker.kind === "agents" ? "agent" : "person";
		const makes = makesOf(own.make, counted, maker, here, catalog, guests);
		if (view !== undefined) view.makes = { make: own.make, counted, catalog, makes };
		this.#context.telemetry.metrics?.counter("things.world.makes").add(1);
		return makes;
	}

	/** The make catalog in use, built at its first use. */
	#catalogNow(): MakeCatalog {
		this.#catalog ??= this.#makeCatalog();
		return this.#catalog;
	}

	/** Who `asker` is for one question: a person's entries read once; an owner and the server get everything. */
	#who(asker: Asker): Who {
		if (asker.kind !== "person") {
			return { asker, entries: undefined, everything: asker.kind === "server", personKey: undefined };
		}
		const entries = personOf(this.c, asker.person);
		return { asker, entries, everything: entries.owner, personKey: partyKey(asker) };
	}

	/** Rule 4: whom `who` counts as in a workspace with `access` (the Agents party everywhere: itself). */
	#counted(access: WorkspaceAccess, who: Who): Counted {
		const { asker } = who;
		switch (asker.kind) {
			case "person":
				return personCounts(access, who.personKey!, who.entries!);
			case "agent":
				return agentCounts(access, partyKey(asker));
			case "agents":
				return THE_AGENTS;
			case "server":
				return NOBODY;
		}
	}

	/**
	 * What workspace `id` ends up with: from its memo, else computed from its parent's and its entries, memoized where
	 * it is asked again (`#keeps`).
	 */
	#accessOf(id: string, context: Context): WorkspaceAccess {
		const memo = this.#memos.get(id);
		if (memo !== undefined) return memo.access;
		const kinds = this.#kinds();
		const entries = entriesOf(this.c, id, kinds, this.#reported, context);
		let access: WorkspaceAccess;
		// A workspace that does not exist, or whose line above is cut (a removal under way), gives nothing.
		if (entries === undefined) access = GONE;
		else {
			const above = entries.parent === "" ? ABOVE_THE_ROOT : this.#accessOf(entries.parent, context);
			access = accessHere(above, entries, kinds, this.#ownHere(id, entries, kinds));
			this.#context.telemetry.metrics?.counter("things.world.computes").add(1);
		}
		if (entries !== undefined && this.#keeps(id)) {
			this.#memos.set(id, { access, parent: entries.parent });
			addTo(this.#memoKids, entries.parent, id);
		}
		return access;
	}

	/** Whether `id`'s result is memoized: workspaces below it ask for it, or a view watches it. */
	#keeps(id: string): boolean {
		return this.#viewsAt.has(id) || this.c.workspaces.index("children").get(id).size > 0;
	}

	/**
	 * Whether viewer `state` sees line `line` (a view's admission of a line, rule 4 for one viewer): not under a cut
	 * line; the owner always; anyone else counted there, from the parent's memoized result and the line's own member
	 * and switch rows read by key for the viewer's parties (a leaf builds no entries).
	 */
	#seesLine(state: ViewerState, line: WorkspaceLine): boolean {
		const above = line.parent === "" ? ABOVE_THE_ROOT : this.#accessOf(line.parent, this.#context);
		if (above === GONE) return false;
		if (state.owner) return true;
		const workspace = line.workspace;
		return countsAt(
			above,
			line.showsPeople,
			state.parties,
			state.viewer.kind === "person",
			(party) => this.c.members.get({ workspace, partyKey: party }) !== undefined,
			(party) => this.c.switches.get({ workspace, itemKey: party })?.shown,
		);
	}

	/**
	 * Whether owner `state` sees thing `row` at its link in `workspace` (a view's admission of a link): the line is
	 * seen, and a tick of the kind for people is left after what is withheld from the owner's person there.
	 */
	#ownerSeesLink(state: ViewerState, row: ThingLine, workspace: string): boolean {
		if (!state.owner) return false;
		const line = this.c.workspaces.get({ workspace });
		if (line === undefined || !this.#seesLine(state, line)) return false;
		const kinds = this.#kinds();
		// The owner's route at the link: the rows there withholding from their person (rule 5 for an owner).
		const taken = new Set<string>();
		for (const tick of this.c.ticks.index("at").get(workspace, row.thing).values()) {
			if (tick.gives || tick.partyKey !== state.key) continue;
			for (const entry of entriesOfRow(tick, kinds, this.#reported, this.#context)) taken.add(entry.tick);
		}
		return ownerAnswer(row.kind, kinds, 0, row, taken) !== undefined;
	}

	/** The workspace kinds and thing kinds `of` selects now: those named, an interface's, or every registered one. */
	#kindsOf(of: ViewSpec["of"]): { readonly lines: ReadonlySet<string>; readonly things: ReadonlySet<string> } {
		const lines = new Set<string>();
		const things = new Set<string>();
		const kinds = this.#kinds();
		for (const kind of this.#catalogNow().kinds) {
			const selected =
				of.kind === "all" ||
				(of.kind === "kinds" && of.kinds.includes(kind.name)) ||
				(of.kind === "interface" && kind.of === "thing" && kinds.interfaceOf(kind.name) === of.name);
			if (selected) (kind.of === "workspace" ? lines : things).add(kind.name);
		}
		return { lines, things };
	}

	/** Workspace `id`'s own thing from its entries, its Make rows kept when they equal those it had (`#make`). */
	#ownHere(id: string, entries: WorkspaceEntries, kinds: KindsLookup): OwnHere {
		const rows = makeRowsOf(entries.ownTicks);
		const kept = this.#make.get(id);
		if (kept !== undefined && sameMakeRows(kept, rows)) return ownHere(entries, kinds, kept);
		if (this.#keeps(id)) this.#make.set(id, rows);
		return ownHere(entries, kinds, rows);
	}
}

/** Whether a workspace line's change decides access: anything the rules or an own answer read (not `view`, a maker). */
function decidesAccess(before: WorkspaceLine, after: WorkspaceLine): boolean {
	return (
		before.kind !== after.kind ||
		before.name !== after.name ||
		before.parent !== after.parent ||
		before.pathText !== after.pathText ||
		before.showsThings !== after.showsThings ||
		before.showsPeople !== after.showsPeople ||
		(before.archivedBy === null) !== (after.archivedBy === null)
	);
}

function emptyPending(): Pending {
	return {
		workspaces: new Set(),
		refiled: new Set(),
		renamed: new Set(),
		persons: new Set(),
		parties: new Set(),
		all: false,
	};
}

/** The ops that turn `before` into `after`: a thing's answer set, or deleted. */
function opsBetween(before: Answers, after: Answers): Op[] {
	const ops: Op[] = [];
	for (const thing of Object.keys(before)) if (after[thing] === undefined) ops.push(["d", [thing]]);
	for (const [thing, answer] of Object.entries(after)) if (before[thing] !== answer) ops.push(["s", [thing], answer]);
	return ops;
}

function addTo<T>(sets: Map<string, Set<T>>, key: string, value: T): void {
	const set = sets.get(key) ?? new Set<T>();
	sets.set(key, set.add(value));
}

function removeFrom<T>(sets: Map<string, Set<T>>, key: string, value: T): void {
	const set = sets.get(key);
	if (set?.delete(value) && set.size === 0) sets.delete(key);
}

/** One workspace on the way up from a workspace's own answer: its id, workspace kind, whether the caller is present. */
type PathStep = { readonly id: string; readonly kind: string; readonly present: boolean };

/**
 * The app a workspace inherits (target §8), from `path`, the workspace then each ancestor up to the root: the nearest
 * whose workspace kind declares an app view (itself included), the highest from there down the caller is present in,
 * the workspace kinds strictly between; `null` for none.
 */
function appOf(path: readonly PathStep[], catalog: MakeCatalog): AppInfo | null {
	for (let at = 0; at < path.length; at++) {
		const step = path[at]!;
		const view = catalog.workspaceKind(step.kind)?.app;
		if (view === undefined) continue;
		// The workspace itself is present (its answer exists), so one is found.
		let highest = 0;
		for (let i = at; i >= 0; i--) {
			if (path[i]!.present) {
				highest = i;
				break;
			}
		}
		const between: string[] = [];
		for (let i = at - 1; i > 0; i--) between.push(path[i]!.kind);
		return { view, kind: step.kind, workspace: step.id, highest: path[highest]!.id, between };
	}
	return null;
}

/**
 * Whether two countings name the same parties (in order: `#counted` lists them so) and the same named party. Their
 * `guests` and `agent` follow from the parties and the asker (a group's Guests flag never changes), so they need no
 * comparing.
 */
function sameCounted(a: Counted, b: Counted): boolean {
	return (
		a.named === b.named &&
		a.parties.length === b.parties.length &&
		a.parties.every((party, i) => party === b.parties[i])
	);
}
