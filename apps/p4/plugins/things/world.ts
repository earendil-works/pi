// The World: the things store's tables in memory (Chord's cached tables, `caches.ts`) with the rules computed over them
// and the views that follow them, in the store's object. It replaces the hand-made access index: nothing is loaded or
// forgotten, nothing is read again after a commit; a write tells nothing by hand, the caches' change feed says which
// rows changed. This part answers what a workspace gives a caller (`Gives`, every admission's source) and what a caller
// may do with a group (`GroupAccess`), through the rules' questions (`judge.ts`) over its memos; and it keeps the World
// views (`world-views.ts`) current.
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
// The World follows every commit of the store: the caches' listeners drop memos at once (inside the commit's
// publication: a read between the adoption and the flush finds no stale memo) and the views are asked at the flush, on
// the microtask after the commit's feeds, before the write that made it answers. A write's own checks are no question
// of the World's: they run in the write's commit step over the caches through the step (`judge.ts`), so nothing here
// is a queue. The Agents party (`AGENTS`)
// is an asker too: what every session's agents get in a workspace.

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
import { type Caller, partyKey } from "./contract.ts";
import { entriesOfRow, personOf } from "./entries.ts";
import { computeAccess, Judge, type MakesBasis, type Who } from "./judge.ts";
import type { Kinds } from "./lookup.ts";
import { type MakeCatalog, type MakeRows, sameCatalog, sameMakeRows } from "./makes.ts";
import type { Mark } from "./marks.ts";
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
import type { SummaryReads } from "./summaries.ts";
import type { ViewerState } from "./world-view.ts";
import type { ViewSpec } from "./world-view-spec.ts";
import { Views } from "./world-views.ts";

/** What a workspace gives a caller: each thing with an answer, by thing id. */
export type Answers = Readonly<Record<string, Answer>>;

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

/**
 * What a World reads besides its caches, now: the kinds, the Make catalog, the declared marks, and each kind's summary
 * in use (the store's, `summaries-in-use.ts`).
 */
export type WorldSources = {
	readonly kinds: () => Kinds;
	readonly catalog: () => MakeCatalog;
	readonly marks: () => ReadonlyMap<string, TableItem<Mark>>;
	readonly summaries: SummaryReads;
};

/** The World of one store object: `attach` for `Gives`, `attachGroup` for `GroupAccess`, `views` for lists. */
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
	/** The rules' questions over the caches as adopted, with the memos (`judge.ts`). */
	readonly judge: Judge;
	#closed = false;
	readonly #unsubscribe: (() => void)[] = [];

	/** The World over caches `c`, reading what `reads` gives, its own work under `context` (the store attempt's). */
	constructor(c: Caches, { kinds, catalog, marks, summaries }: WorldSources, context: Context) {
		this.c = c;
		this.#kinds = kinds;
		this.#makeCatalog = catalog;
		this.#context = context;
		this.judge = new Judge({
			reads: c,
			kinds,
			catalog: () => this.#catalogNow(),
			accessOf: (workspace) => this.#accessOf(workspace),
			reported: this.#reported,
			context,
		});
		this.views = new Views(
			c,
			{
				c,
				seesLine: (state, line) => this.#seesLine(state, line),
				ownerSeesLink: (state, row, workspace) => this.#ownerSeesLink(state, row, workspace),
				summaries,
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
				this.views.feed.lines(changes);
				for (const { before, after } of changes) this.#line(before, after);
				// The views follow a fact no access reads (an activity report) too.
				this.#schedule();
			}),
			c.things.subscribe((changes) => {
				this.views.feed.things(changes);
				for (const { before, after } of changes) {
					// A thing's name is the one fact an answer carries that no access row does.
					if (before !== undefined && after !== undefined && before.name !== after.name) {
						this.#pending.renamed.add(after.thing);
					}
				}
				this.#schedule();
			}),
			c.links.subscribe((changes) => {
				this.views.feed.links(changes);
				this.#rows(changes);
			}),
			c.members.subscribe((changes) => {
				this.views.feed.members(changes);
				// A new line of a party (or one gone): where it may be present changed, which its group views follow.
				for (const { before, after } of changes) this.#pending.parties.add((after ?? before)!.partyKey);
				this.#rows(changes);
			}),
			c.switches.subscribe((changes) => {
				this.views.feed.switches(changes);
				this.#rows(changes);
			}),
			c.ticks.subscribe((changes) => {
				this.views.feed.ticks(changes);
				this.#rows(changes);
			}),
			c.marks.subscribe((changes) => {
				this.views.feed.marks(changes);
				this.#schedule();
			}),
			c.persons.subscribe((changes) => {
				this.views.feed.persons(changes);
				for (const { before, after } of changes) this.#pending.persons.add((after ?? before)!.person);
				this.#schedule();
			}),
			c.groups.subscribe((changes) => {
				this.views.feed.groups(changes);
				// A group made or gone; its members' own rows tell their persons (the groupMembers feed).
				for (const { before, after } of changes) {
					this.#pending.parties.add(partyKey({ kind: "group", group: (after ?? before)!.group }));
				}
				this.#schedule();
			}),
			c.groupMembers.subscribe((changes) => {
				this.views.feed.groupMembers(changes);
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
	async attach(workspace: string, asker: Asker, observer: FollowObserver<unknown>): Promise<Attachment | undefined> {
		if (!this.open) return undefined;
		const view: View = { workspace, asker, observer, last: NO_ANSWERS, makes: undefined };
		this.#views.add(view);
		if (!this.#watched(workspace)) this.#fileWatched(workspace);
		addTo(this.#viewsAt, workspace, view);
		if (asker.kind === "person") addTo(this.#viewsOf, asker.person, view);
		view.last = this.#answers(view);
		this.#context.telemetry.metrics?.counter("things.world.attaches").add(1);
		return { value: view.last, detach: () => this.#detach(view) };
	}

	/**
	 * The kinds changed (a plugin loaded, reloaded or removed), the store's snapshot of them installed: every memo is
	 * dropped (its grants' ticks read anew through `tickMapping`), every view asked, every World view resolved again.
	 */
	kindsChanged(): void {
		this.#catalog = undefined;
		this.#pending.all = true;
		this.flush();
		this.views.redeclared();
	}

	/**
	 * The registered workspace kinds changed: the make catalog is built again; only when what `makes` and `info.app`
	 * read of it differs (field by field) does it replace the one in use and every view is asked.
	 */
	catalogChanged(): void {
		const next = this.#makeCatalog();
		// What a list view selects reads every registered workspace kind: re-resolved at any change.
		this.views.redeclared();
		if (this.#catalog !== undefined && sameCatalog(this.#catalog, next)) return;
		this.#catalog = next;
		for (const view of this.#views) this.#ask(view);
	}

	/** The answer `caller` gets for `thing` in `workspace` now (`undefined`: nothing): not live (`Things.answerOf`). */
	answerNow(workspace: string, thing: string, caller: Caller): Answer | undefined {
		return this.judge.answer(workspace, thing, caller);
	}

	/**
	 * Attaches `observer` to what `caller` may do with group `group` (`GroupAccess`): answers it now, and tells each
	 * change from then on until `detach`; `undefined` once closed.
	 */
	async attachGroup(
		group: string,
		caller: Caller,
		observer: FollowObserver<unknown>,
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
		this.#groupAccess(view, this.judge.who(caller));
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
	 * that decides access changed. Called on the microtask after a commit's feeds, timed as the World's own work
	 * (`things.world.flush`).
	 */
	flush(): void {
		const started = performance.now();
		this.#flushGives();
		this.views.flush();
		this.#context.telemetry.metrics?.histogram("things.world.flush").record(performance.now() - started);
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

	/** A flush on the next microtask, unless one is due. */
	#schedule(): void {
		if (this.#flushing) return;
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
		const who = this.judge.who(view.caller);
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
	 * What `view`'s caller (`who`) may do with its group now (target §10), where they meet found anew (`meetings`: keyed
	 * reads of their lines), then judged (`#judgeGroup`).
	 */
	#groupAccess(view: GroupView, who: Who): void {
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
		view.meetings = parties.length === 0 ? NO_STRINGS : this.judge.meetings(parties, target);
		this.#judgeGroup(view, who);
	}

	/**
	 * `view`'s access at its kept meetings: the manager check (an owner for a `people`-managed group; Manage people at
	 * the managing workspace itself for a workspace-managed one; nobody here for one a share, a provider or a plugin
	 * manages) gives `change`; a manager, an owner, a member, or a person the group is present for where they meet may
	 * `see`. Records where it looked.
	 */
	#judgeGroup(view: GroupView, who: Who): void {
		const { group, caller } = view;
		const target = partyKey({ kind: "group", group });
		const looked = new Set<string>();
		view.looked = looked;
		view.last = "none";
		const managedBy = this.c.groups.get({ group })?.managedBy;
		if (managedBy === undefined || caller.kind === "server") return;
		if (this.judge.manages(managedBy, who, looked)) {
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
			const access = this.#accessOf(at);
			if (access.present.has(target) && this.judge.counted(access, who) !== NOBODY) {
				looked.add(at);
				view.last = "see";
				return;
			}
		}
		for (const at of view.meetings) looked.add(at);
	}

	/**
	 * The view's answers now (rule 5): an owner (and the server) every tick for people of each available thing (items
	 * 78, 99), anyone else the answer of their counted parties; the workspace's own thing among them (item 88). The
	 * last answers when nothing differs, and each unchanged thing's answer object kept.
	 */
	#answers(view: View): Answers {
		const judge = this.judge;
		const access = this.#accessOf(view.workspace);
		const who = judge.who(view.asker);
		const counted = who.everything ? NOBODY : judge.counted(access, who);
		const kinds = this.#kinds();
		const last = view.last;
		const answers: Record<string, Answer> = {};
		const depths = judge.depths(view.workspace);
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
			put(thing, judge.thingAnswer(thing, given, depths, who, counted, kinds));
		if (access.own !== undefined) put(access.own.id, judge.ownAnswer(view.workspace, access, who, counted, view));
		return same && size === Object.keys(last).length ? last : answers;
	}

	/** The make catalog in use, built at its first use. */
	#catalogNow(): MakeCatalog {
		this.#catalog ??= this.#makeCatalog();
		return this.#catalog;
	}

	/**
	 * What workspace `id` ends up with: from its memo, else computed from its parent's and its entries, memoized where
	 * it is asked again (`#keeps`).
	 */
	#accessOf(id: string): WorkspaceAccess {
		const memo = this.#memos.get(id);
		if (memo !== undefined) return memo.access;
		const kinds = this.#kinds();
		const computed = computeAccess(
			this.c,
			id,
			kinds,
			(parent) => this.#accessOf(parent),
			(entries) => this.#ownHere(id, entries, kinds),
			this.#reported,
			this.#context,
		);
		// A workspace that does not exist, or whose line above is cut (a removal under way), gives nothing.
		if (computed === undefined) return GONE;
		this.#context.telemetry.metrics?.counter("things.world.computes").add(1);
		if (this.#keeps(id)) {
			this.#memos.set(id, computed);
			addTo(this.#memoKids, computed.parent, id);
		}
		return computed.access;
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
		const above = line.parent === "" ? ABOVE_THE_ROOT : this.#accessOf(line.parent);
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
