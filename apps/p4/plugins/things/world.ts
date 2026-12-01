// The World: the things store's tables in memory (Chord's cached tables, `caches.ts`) with the rules computed over them
// and the views that follow them, in the store's object. It replaces the hand-made access index: nothing is loaded or
// forgotten, nothing is read again after a commit; a write tells nothing by hand, the caches' change feed says which
// rows changed. This part answers what a workspace gives a caller (`Gives`, every admission's source), what a caller may
// do with a group (`GroupAccess`), and the checks a write asks in its operation (`Asks`).
//
// What a workspace ends up with (`WorkspaceAccess`, the rules' rules 1 to 3) is computed from its parent's and its own
// entries (`entries.ts`, five keyed cache reads) and memoized only where it is asked again and again: at a workspace
// with workspaces below it (whose children ask for it) and at one a view watches. Every other one (a session nobody
// holds) is computed when asked and not kept, so memory follows the containers and the views, never the leaves. A
// commit's changed rows drop the memos at and below the workspace they are in (only the rows that decide access: an
// activity report or a summary drops nothing) and ask the views there again; a renamed thing asks the views that can
// show it; a person's owner flag or groups ask their views. A view told only a changed answer, as a new object, and an
// unchanged thing's answer keeps its object (Chord compares by identity first).
//
// Writes run one at a time (`commit`), each followed by the World before it answers, so a caller's next admission sees
// it; a checked write (`commitIf`) asks its check in the same turn of that queue. The feed's listeners drop memos at once
// (inside the commit's publication: a read between the adoption and the flush finds no stale memo); the views are asked
// once the commit resolved (`flush`).

import { type CachedChange, ChordError, type Context, type FollowObserver, reportError } from "@earendil-works/p4/v1";
import type { Caches, WorkspaceLine } from "./caches.ts";
import { type Caller, type ManagedBy, partyKey } from "./contract.ts";
import { entriesOf, personOf } from "./entries.ts";
import type { Kinds } from "./lookup.ts";
import {
	type MakeCatalog,
	type MakeRows,
	type Makes,
	makesOf,
	ownerMakesOf,
	sameCatalog,
	sameMakeRows,
} from "./makes.ts";
import {
	ABOVE_THE_ROOT,
	type Answer,
	accessHere,
	agentCounts,
	answerOf,
	type Counted,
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
import type { AppInfo } from "./workspace.ts";

/** What a workspace gives a caller: each thing with an answer, by thing id. */
export type Answers = Readonly<Record<string, Answer>>;

/**
 * What a check inside a write's operation (`commitIf`) asks: the answer a caller gets for a thing now, whether a thing
 * is available in a workspace at all (not hidden on its way there), what the picker offers, and the group manager
 * check.
 */
export type Asks = {
	answer(workspace: string, thing: string, caller: Caller, context: Context): Promise<Answer | undefined>;
	available(workspace: string, thing: string, context: Context): Promise<boolean>;
	offered: Offered;
	/**
	 * Whether `caller` passes group `group`'s manager check now (target §10; the group view's `change`, not live): the
	 * server always; Manage people at the managing workspace itself for a workspace-managed group; an owner for one
	 * `people` manage; nobody here for a share's, a provider's or a plugin's. False for a group that doesn't exist.
	 */
	mayChange(group: string, caller: Caller, context: Context): Promise<boolean>;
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
) => Promise<ReadonlySet<string>>;

/**
 * What a caller may do with a group (`Group`'s admission, target §10): change its members (the manager check), see its
 * info and members (a manager, an owner, a member, or one it is present for: the group presence), or nothing.
 */
export type GroupAccess = "change" | "see" | "none";

/** An attached group view: the caller's access to the group now, and how to stop. */
export type GroupAttachment = { readonly value: GroupAccess; detach(): void };

/** An attached watcher: the answers now, and how to stop. */
export type Attachment = { readonly value: Answers; detach(): void };

/** A workspace's memo: what it ends up with, and its path text (what a change above it finds it by). */
type Memo = {
	readonly access: WorkspaceAccess;
	readonly pathText: string;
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

/** One attached watcher of what a workspace gives a caller (a `Gives`): its observer and the answers last told. */
type View = {
	readonly workspace: string;
	readonly caller: Caller;
	readonly observer: FollowObserver<unknown>;
	last: Answers;
	makes: MakesBasis | undefined;
};

/**
 * One attached group view (`GroupAccess`): what `caller` may do with group `group`; the workspaces whose change can
 * change its answer (where it looked), the keys a commit must touch to change it besides those (the group's party key,
 * the caller's, its person's id and their groups' keys), and what it told last.
 */
type GroupView = {
	readonly group: string;
	readonly caller: Caller;
	readonly observer: FollowObserver<unknown>;
	looked: ReadonlySet<string>;
	keys: ReadonlySet<string>;
	last: GroupAccess;
};

/** One op of a followed value's change (Chord's delta op; its module is not part of the API). */
type Op = Extract<Parameters<FollowObserver<unknown>["advance"]>[0], { readonly kind: "value" }>["ops"][number];

/** What the commits since the last flush changed that decides access: workspaces, things renamed, persons, parties. */
type Pending = {
	/** Changed workspaces by id, with the path text they had or have (their subtrees' views are asked). */
	readonly workspaces: Map<string, string>;
	readonly renamed: Set<string>;
	readonly persons: Set<string>;
	readonly parties: Set<string>;
	all: boolean;
};

const NO_ANSWERS: Answers = {};
const NO_STRINGS: ReadonlySet<string> = new Set();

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
	/** Each memoized or viewed workspace's own Make rows, kept while they stay equal: what a view's `makes` reuse. */
	readonly #make = new Map<string, MakeRows>();
	readonly #views = new Set<View>();
	readonly #viewsAt = new Map<string, Set<View>>();
	readonly #viewsOf = new Map<string, Set<View>>();
	readonly #groupViews = new Set<GroupView>();
	readonly #groupViewsAt = new Map<string, Set<GroupView>>();
	readonly #groupViewsOf = new Map<string, Set<GroupView>>();
	#pending: Pending = emptyPending();
	#flushing = false;
	#queue: Promise<unknown> = Promise.resolve();
	#closed = false;
	readonly #unsubscribe: (() => void)[] = [];

	/** The World over caches `c`, the kinds read through `kinds`, its own work under `context` (the store attempt's). */
	constructor(c: Caches, kinds: () => Kinds, makeCatalog: () => MakeCatalog, context: Context) {
		this.c = c;
		this.#kinds = kinds;
		this.#makeCatalog = makeCatalog;
		this.#context = context;
		this.#unsubscribe.push(
			c.workspaces.subscribe((changes) => {
				for (const { before, after } of changes) this.#line(before, after);
			}),
			c.things.subscribe((changes) => {
				for (const { before, after } of changes) {
					if (before === undefined || after === undefined || before.name !== after.name) {
						this.#pending.renamed.add((after ?? before)!.thing);
					}
				}
				this.#schedule();
			}),
			c.links.subscribe((changes) => this.#rows(changes)),
			c.members.subscribe((changes) => {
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
				for (const { before, after } of changes) {
					const group = (after ?? before)!.group;
					this.#pending.parties.add(partyKey({ kind: "group", group }));
					for (const { person } of c.groupMembers.index("byGroup").get(group).values()) {
						this.#pending.persons.add(person);
					}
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
	 * Attaches `observer` to what `workspace` gives `caller`: answers the answers now, and tells the observer each
	 * changed value from then on, until `detach`. `undefined` once it closed.
	 */
	async attach(
		workspace: string,
		caller: Caller,
		observer: FollowObserver<unknown>,
		context: Context,
	): Promise<Attachment | undefined> {
		if (!this.open) return undefined;
		const view: View = { workspace, caller, observer, last: NO_ANSWERS, makes: undefined };
		this.#views.add(view);
		addTo(this.#viewsAt, workspace, view);
		if (caller.kind === "person") addTo(this.#viewsOf, caller.person, view);
		view.last = this.#answers(view, context);
		this.#context.telemetry.metrics?.counter("things.world.attaches").add(1);
		return { value: view.last, detach: () => this.#detach(view) };
	}

	/**
	 * Runs `transaction`, one commit of the store, one at a time with every other write, then follows it (the views
	 * its changed rows concern are asked); answers what the transaction answers once they were told. Its wait in the
	 * queue, its commit and the World's work are timed apart (`things.store.wait`, `things.store.commit`,
	 * `things.world.flush`).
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
				offered: async (workspace, candidates, caller, context) =>
					this.offered(workspace, candidates, caller, context),
				answer: async (workspace, thing, caller, context) => this.answerNow(workspace, thing, caller, context),
				available: async (workspace, thing, context) => this.#accessOf(workspace, context).things.has(thing),
				mayChange: async (group, caller, context) => {
					if (caller.kind === "server") return true;
					const managedBy = this.c.groups.get({ group })?.managedBy;
					return managedBy !== undefined && this.#manages(managedBy, caller, new Set(), context);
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
		try {
			return await transaction();
		} finally {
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
		});
	}

	/**
	 * The registered workspace kinds changed: the make catalog is built again, in the queue; only when what `makes` and
	 * `info.app` read of it differs (field by field) does it replace the one in use and every view is asked.
	 */
	catalogChanged(): Promise<void> {
		return this.#run(async () => {
			const next = this.#makeCatalog();
			if (this.#catalog !== undefined && sameCatalog(this.#catalog, next)) return;
			this.#catalog = next;
			for (const view of this.#views) this.#ask(view);
		});
	}

	/** The answer `caller` gets for `thing` in `workspace` now (`undefined`: nothing): not live (`Things.answerOf`). */
	answerNow(workspace: string, thing: string, caller: Caller, context: Context): Answer | undefined {
		const access = this.#accessOf(workspace, context);
		const everything = this.#everything(caller);
		const counted = everything ? NOBODY : this.#counted(access, caller);
		if (access.own?.id === thing) return this.#ownAnswer(workspace, access, caller, counted, context);
		const given = access.things.get(thing);
		if (given === undefined) return undefined;
		return this.#thingAnswer(
			thing,
			given,
			this.#depths(workspace),
			everything,
			ownerKeyOf(caller),
			counted,
			this.#kinds(),
		);
	}

	/** What the picker offers `caller` (`Offered`), now: not live. */
	offered(
		workspace: string | undefined,
		candidates: Iterable<string>,
		caller: Caller,
		context: Context,
	): ReadonlySet<string> {
		const parties = new Set<string>();
		const add = (access: WorkspaceAccess) => {
			for (const party of access.present) if (!access.hidden.has(party)) parties.add(party);
		};
		if (workspace !== undefined) add(this.#accessOf(workspace, context));
		for (const at of candidates) {
			const access = this.#accessOf(at, context);
			if (this.#counted(access, caller) !== NOBODY) add(access);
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
		const view: GroupView = { group, caller, observer, looked: NO_STRINGS, keys: NO_STRINGS, last: "none" };
		this.#groupAccess(view, context);
		this.#groupViews.add(view);
		this.#indexGroupView(view);
		this.#context.telemetry.metrics?.counter("things.world.attaches").add(1);
		return { value: view.last, detach: () => this.#detachGroup(view) };
	}

	/** What is held: the memoized workspaces, and the views of both kinds attached. */
	held(): { readonly memos: number; readonly views: number } {
		return { memos: this.#memos.size, views: this.#views.size + this.#groupViews.size };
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
		this.#memos.clear();
		for (const observer of observers) observer.end({ kind: "failed", error });
	}

	/**
	 * Asks the views the changes since the last flush concern, each told only a changed value; nothing when nothing
	 * that decides access changed. Called once a commit resolved, and on the next microtask after any feed (a write's
	 * commit outside `commit`, which none of the store's makes, still reaches its views).
	 */
	flush(): void {
		const pending = this.#pending;
		this.#pending = emptyPending();
		if (this.#closed) return;
		if (pending.all) {
			this.#memos.clear();
			for (const view of this.#views) this.#ask(view);
			for (const view of this.#groupViews) this.#askGroup(view);
			return;
		}
		const asked = new Set<View>();
		if (pending.workspaces.size > 0) for (const view of this.#viewsUnder(pending.workspaces)) asked.add(view);
		// A renamed thing: the views where it is available, at and below each workspace linking it.
		const linking = new Map<string, string>();
		for (const thing of pending.renamed) {
			for (const { workspace } of this.c.links.index("byThing").get(thing).values()) {
				const line = this.c.workspaces.get({ workspace });
				if (line !== undefined) linking.set(workspace, line.pathText);
			}
		}
		if (linking.size > 0) for (const view of this.#viewsUnder(linking)) asked.add(view);
		for (const person of pending.persons) for (const view of this.#viewsOf.get(person) ?? []) asked.add(view);
		for (const view of asked) this.#ask(view);
		this.#askGroups(pending);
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

	/** A changed workspace line: a change of what decides access drops the memos at and below it (old and new place). */
	#line(before: WorkspaceLine | undefined, after: WorkspaceLine | undefined): void {
		if (before !== undefined && after !== undefined && !decidesAccess(before, after)) return;
		if (before !== undefined) this.#changedAt(before.workspace, before.pathText);
		if (after !== undefined) this.#changedAt(after.workspace, after.pathText);
		else this.#make.delete(before!.workspace);
	}

	/** Changed rows of a table filed by workspace: each drops the memos at and below its workspace. */
	#rows(changes: readonly CachedChange<{ readonly workspace: string }>[]): void {
		for (const { before, after } of changes) {
			const workspace = (after ?? before)!.workspace;
			const line = this.c.workspaces.get({ workspace });
			this.#changedAt(workspace, line?.pathText ?? this.#memos.get(workspace)?.pathText ?? "");
		}
	}

	/** Something that decides access changed at `workspace` (path text `pathText`, `""` if it has none). */
	#changedAt(workspace: string, pathText: string): void {
		this.#pending.workspaces.set(workspace, pathText);
		this.#memos.delete(workspace);
		if (pathText !== "" && this.#hasBelow(workspace)) {
			for (const [id, memo] of this.#memos) if (memo.pathText.startsWith(pathText)) this.#memos.delete(id);
		}
		this.#schedule();
	}

	/** Whether workspaces are below `workspace` (a cut top line's lines below keep naming it as their parent). */
	#hasBelow(workspace: string): boolean {
		return this.c.workspaces.index("children").get(workspace).size > 0;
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

	/**
	 * The views at the workspaces of `changed` and below them: those at one of them by key; those below found by their
	 * path (one walk of the views' workspaces, only for a changed workspace with workspaces below it).
	 */
	*#viewsUnder(changed: ReadonlyMap<string, string>): Generator<View> {
		let deep = false;
		for (const [workspace, pathText] of changed) {
			yield* this.#viewsAt.get(workspace) ?? [];
			if (pathText !== "" && this.#hasBelow(workspace)) deep = true;
		}
		if (!deep) return;
		for (const [workspace, views] of this.#viewsAt) {
			if (changed.has(workspace)) continue;
			const line = this.c.workspaces.get({ workspace });
			if (line === undefined) continue;
			if (this.#isBelow(line, changed)) yield* views;
		}
	}

	/** Whether `line` is below one of the workspaces of `changed` (by its path text). */
	#isBelow(line: WorkspaceLine, changed: ReadonlyMap<string, string>): boolean {
		for (const pathText of changed.values()) if (pathText !== "" && line.pathText.startsWith(pathText)) return true;
		return false;
	}

	/** Asks `view` again: tells its observer the answers when they changed. */
	#ask(view: View): void {
		if (!this.#views.has(view)) return;
		this.#context.telemetry.metrics?.counter("things.world.asks").add(1);
		const before = view.last;
		const after = this.#answers(view, this.#context);
		if (after === before) return;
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
		if (view.caller.kind === "person") removeFrom(this.#viewsOf, view.caller.person, view);
		if (!this.#viewsAt.has(view.workspace) && !this.#keeps(view.workspace)) {
			this.#memos.delete(view.workspace);
			this.#make.delete(view.workspace);
		}
	}

	/** Stops group view `view`. */
	#detachGroup(view: GroupView): void {
		if (!this.#groupViews.delete(view)) return;
		this.#unindexGroupView(view);
	}

	/** Files `view` under the workspaces it looked at and the keys a commit must touch to change it. */
	#indexGroupView(view: GroupView): void {
		for (const at of view.looked) addTo(this.#groupViewsAt, at, view);
		for (const key of view.keys) addTo(this.#groupViewsOf, key, view);
	}

	/** Takes `view` out of both indexes. */
	#unindexGroupView(view: GroupView): void {
		for (const at of view.looked) removeFrom(this.#groupViewsAt, at, view);
		for (const key of view.keys) removeFrom(this.#groupViewsOf, key, view);
	}

	/**
	 * Asks again the group views `pending` can change, found through their indexes: one whose person, party, group or
	 * one of the person's groups changed, or one that looked at a changed workspace or one below it.
	 */
	#askGroups(pending: Pending): void {
		if (this.#groupViews.size === 0) return;
		const asked = new Set<GroupView>();
		for (const key of [...pending.persons, ...pending.parties]) {
			for (const view of this.#groupViewsOf.get(key) ?? []) asked.add(view);
		}
		for (const [at, views] of this.#groupViewsAt) {
			if (pending.workspaces.has(at)) for (const view of views) asked.add(view);
			else {
				const line = this.c.workspaces.get({ workspace: at });
				if (line === undefined || this.#isBelow(line, pending.workspaces))
					for (const view of views) asked.add(view);
			}
		}
		for (const view of asked) this.#askGroup(view);
	}

	/** Asks group view `view` again: tells its observer a changed access. */
	#askGroup(view: GroupView): void {
		if (!this.#groupViews.has(view)) return;
		this.#context.telemetry.metrics?.counter("things.world.group_asks").add(1);
		const before = view.last;
		this.#unindexGroupView(view);
		this.#groupAccess(view, this.#context);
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
	 * What `view`'s caller may do with its group now (target §10): the manager check (an owner for a `people`-managed
	 * group; Manage people at the managing workspace itself for a workspace-managed one; nobody here for one a share, a
	 * provider or a plugin manages) gives `change`; a manager, an owner, a member, or a person the group is present for
	 * may `see`. The group is present for the caller somewhere only if it is where their lines meet (`meetings`).
	 * Records where it looked and the keys that can change it.
	 */
	#groupAccess(view: GroupView, context: Context): void {
		const { group, caller } = view;
		const looked = new Set<string>();
		const target = partyKey({ kind: "group", group });
		const keys = new Set([target]);
		view.looked = looked;
		view.keys = keys;
		view.last = "none";
		const managedBy = this.c.groups.get({ group })?.managedBy;
		if (managedBy === undefined || caller.kind === "server") return;
		keys.add(partyKey(caller));
		const entries = caller.kind === "person" ? personOf(this.c, caller.person) : undefined;
		if (caller.kind === "person") keys.add(caller.person);
		for (const { party } of entries?.groups ?? []) keys.add(party);
		if (this.#manages(managedBy, caller, looked, context)) {
			view.last = "change";
			return;
		}
		if (entries === undefined || caller.kind !== "person") return;
		if (entries.owner || entries.groups.some(({ party }) => party === target)) {
			view.last = "see";
			return;
		}
		const parties = [partyKey(caller), ...entries.groups.map(({ party }) => party)];
		const meetings = this.meetings(parties, target);
		for (const at of meetings) {
			const access = this.#accessOf(at, context);
			if (access.present.has(target) && this.#counted(access, caller) !== NOBODY) {
				looked.add(at);
				view.last = "see";
				return;
			}
		}
		for (const at of meetings) looked.add(at);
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
	#manages(managedBy: ManagedBy, caller: Caller, looked: Set<string>, context: Context): boolean {
		switch (managedBy.kind) {
			case "workspace": {
				looked.add(managedBy.workspace);
				const own = this.answerNow(managedBy.workspace, managedBy.workspace, caller, context);
				return own?.ticks.includes("managePeople") === true;
			}
			case "people":
				return caller.kind === "person" && personOf(this.c, caller.person).owner;
			default:
				return false;
		}
	}

	/**
	 * The answer for `thing`, available as `given` in a workspace whose ancestors are at `depths`: an owner's (and the
	 * server's) every tick for people (`everything`), less what is withheld from the owner's person (`ownerKey`, none
	 * for the server), anyone else's what `counted` gives; its name from the cache.
	 */
	#thingAnswer(
		thing: string,
		given: ThingHere,
		depths: ReadonlyMap<string, number>,
		everything: boolean,
		ownerKey: string | undefined,
		counted: Counted,
		kinds: KindsLookup,
	): Answer | undefined {
		const depth = depths.get(given.at) ?? 0;
		const row = this.c.things.get({ thing });
		// A link's thing is there in the same commit (the store writes both); a thing gone is answered for by nobody.
		if (row === undefined) return undefined;
		if (!everything) return answerOf(given, counted, kinds, depth, row);
		return ownerAnswer(
			given.kind,
			kinds,
			depth,
			row,
			ownerKey === undefined ? undefined : given.takenFromNamed.get(ownerKey),
		);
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
		const { caller } = view;
		const owner = this.#everything(caller);
		const counted = owner ? NOBODY : this.#counted(access, caller);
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
			put(thing, this.#thingAnswer(thing, given, depths, owner, ownerKeyOf(caller), counted, kinds));
		if (access.own !== undefined)
			put(access.own.id, this.#ownAnswer(view.workspace, access, caller, counted, context, view));
		return same && size === Object.keys(last).length ? last : answers;
	}

	/**
	 * `caller`'s answer on workspace `workspace`'s own thing (its `access`'s), `counted` there: an owner's and the server's every
	 * workspace tick, anyone else's as their parties give it, present or not let in; with the workspaces above it they
	 * are present in (item 96), what they may make there (reused from `view`'s last while its basis stands), whether it
	 * is archived, and the app it inherits.
	 */
	#ownAnswer(
		workspace: string,
		access: WorkspaceAccess,
		caller: Caller,
		counted: Counted,
		context: Context,
		view?: View,
	): Answer | undefined {
		const own = access.own!;
		const kinds = this.#kinds();
		const everything = this.#everything(caller);
		const line = this.c.workspaces.get({ workspace })!;
		const catalog = this.#catalogNow();
		const ownerKey = ownerKeyOf(caller);
		const guests = catalog.workspaceKind(line.kind)?.guests ?? NO_GUESTS;
		const answer = everything
			? ownerOwnAnswer(own.kind, kinds, line, ownerKey === undefined ? undefined : own.takenFromNamed.get(ownerKey))
			: ownAnswerOf(own, counted, kinds, guests, line);
		if (answer === undefined) return undefined;
		const makes = everything
			? ownerMakesOf(catalog, line.kind, ownerKey === undefined ? undefined : own.make.withheld.get(ownerKey))
			: this.#makes(own, caller, counted, line.kind, catalog, guests, view);
		const above: string[] = [];
		const path: PathStep[] = [{ id: workspace, kind: line.kind, present: true }];
		for (let at = line.parent; at !== ""; ) {
			const up = this.c.workspaces.get({ workspace: at })!;
			const present = everything || this.#counted(this.#accessOf(at, context), caller).parties.length > 0;
			if (present) above.push(at);
			path.push({ id: at, kind: up.kind, present });
			at = up.parent;
		}
		return { ...answer, above, makes, archived: access.archived, app: appOf(path, catalog) };
	}

	/**
	 * What `caller`, counted as `counted` in a workspace of workspace kind `here` with own thing `own`, may make there:
	 * `view`'s last while its basis (its own Make rows, those parties, that catalog) stands, else computed and kept as the
	 * view's (a one-shot question computes it).
	 */
	#makes(
		own: OwnHere,
		caller: Caller,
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
		const maker = caller.kind === "agent" ? "agent" : "person";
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

	/** Whether `caller` gets everything available (items 78, 99): an owner, or the server (trusted server code). */
	#everything(caller: Caller): boolean {
		return (
			caller.kind === "server" ||
			(caller.kind === "person" && this.c.persons.get({ person: caller.person })?.owner === 1)
		);
	}

	/** Rule 4: whom `caller` counts as in a workspace with `access`. */
	#counted(access: WorkspaceAccess, caller: Caller): Counted {
		switch (caller.kind) {
			case "person":
				return personCounts(access, partyKey(caller), this.#person(caller.person));
			case "agent":
				return agentCounts(access, partyKey(caller));
			case "server":
				return NOBODY;
		}
	}

	/** Person `person`'s entries now (two keyed reads per group). */
	#person(person: string): PersonEntries {
		return personOf(this.c, person);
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
		const line = this.c.workspaces.get({ workspace: id });
		let access: WorkspaceAccess;
		// A workspace that does not exist, or whose line above is cut (a removal under way), gives nothing.
		if (entries === undefined) access = GONE;
		else {
			const above = entries.parent === "" ? ABOVE_THE_ROOT : this.#accessOf(entries.parent, context);
			access = accessHere(above, entries, kinds, this.#ownHere(id, entries, kinds));
			this.#context.telemetry.metrics?.counter("things.world.computes").add(1);
		}
		if (this.#keeps(id)) this.#memos.set(id, { access, pathText: line?.pathText ?? "" });
		return access;
	}

	/** Whether `id`'s result is memoized: workspaces below it ask for it, or a view watches it. */
	#keeps(id: string): boolean {
		return this.#viewsAt.has(id) || this.c.workspaces.index("children").get(id).size > 0;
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

/** The party key of `caller` when it is a person (whose route an owner's withheld rows take); none for others. */
function ownerKeyOf(caller: Caller): string | undefined {
	return caller.kind === "person" ? partyKey(caller) : undefined;
}

/** A workspace kind's guests defaults when it is unregistered or declares none. */
const NO_GUESTS: readonly string[] = [];

/** Whether a workspace line's change decides access: anything the rules or an own answer read (not `view`, a maker). */
function decidesAccess(before: WorkspaceLine, after: WorkspaceLine): boolean {
	return (
		before.kind !== after.kind ||
		before.name !== after.name ||
		before.parent !== after.parent ||
		before.pathText !== after.pathText ||
		before.showsThings !== after.showsThings ||
		before.showsPeople !== after.showsPeople ||
		before.archivedAt !== after.archivedAt ||
		(before.archivedBy === null) !== (after.archivedBy === null)
	);
}

function emptyPending(): Pending {
	return { workspaces: new Map(), renamed: new Set(), persons: new Set(), parties: new Set(), all: false };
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

/** Whether two countings name the same parties (in order: `#counted` lists them so) and the same named party. */
function sameCounted(a: Counted, b: Counted): boolean {
	return (
		a.named === b.named &&
		a.parties.length === b.parties.length &&
		a.parties.every((party, i) => party === b.parties[i])
	);
}
