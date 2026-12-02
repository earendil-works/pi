// The access index (data model F, decision 62; ported from the access prototype onto Chord's store): what each
// workspace somebody asks about ends up with, kept in memory in the things store's object. Loaded on demand: the first
// question about a workspace reads its entries and its ancestors' (five reads each, `reader.ts`), a person their owner
// flag and groups (two). Computed per workspace from the parent's result, remembered. Only a changed answer is told, as
// a new object (Chord keeps what it is handed and compares by identity first: an answer handed out is never changed).
// Unwatched workspaces and persons are forgotten past a threshold (an eviction threshold, not a truncation: what is
// forgotten is read again when asked). Everything runs one operation at a time, the store's transactions among them
// (`commit`): a load never sees half of one commit and half of the next, and what a commit changed is read again before
// anything else is asked. A re-read that fails publishes nothing of it: the index forgets everything and ends its
// watchers, which attach again and load what is on disk.
//
// The patch rule (decision 176): access facts (links, grants, switches, members, workspace lines and their marks) are
// never patched: after a commit the touched workspaces and persons that are loaded are read again whole by the function
// that loaded them, the results at and below them dropped, and the watchers there asked again. Facts that decide no
// access and an answer carries (a thing's name: the thing facts map, `facts.ts`; its interface comes from the kinds
// lookup) are patched by key: one keyed read per thing a commit's `Touched.facts` names and the map holds, a new entry;
// only when one changed are the watchers that can show the thing asked (at or below a loaded workspace linking it), and
// an unchanged answer keeps its object. Facts a commit's whole re-read of a workspace already brought are not read
// again by key; a name changed there is told the same way, to every loaded workspace linking the thing. A thing's link
// count is the store's column for the lists: no answer carries it, and the index reads and tells nothing for it.

import { ChordError, type Context, type FollowObserver, reportError } from "@earendil-works/p4/v1";
import { type Caller, type ManagedBy, partyKey } from "./contract.ts";
import { FactsMap } from "./facts.ts";
import { type MakeCatalog, type MakeRows, type Makes, makesOf, sameCatalog, sameMakeRows } from "./makes.ts";
import type { Reader } from "./reader.ts";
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
 * What one commit wrote to: the workspaces and persons whose entries on disk differ now (read again whole); the things
 * whose facts that decide no access changed (a rename: patched by key, decision 176).
 */
export type Touched = {
	readonly workspaces: Set<string>;
	readonly persons: Set<string>;
	readonly facts: Set<string>;
	/** The parties put into a workspace (a new line of theirs) or gone (a removed group): their group views look again. */
	readonly parties: Set<string>;
};

/**
 * What a check inside an operation (`commitIf`) asks of the index, unqueued: the answer a caller gets for a thing now,
 * and whether a thing is available in a workspace at all (not hidden on its way there).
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

/** A workspace in memory: its entries (`undefined`: it does not exist) and its result once computed. */
type Loaded = {
	entries: WorkspaceEntries | undefined;
	access: WorkspaceAccess | undefined;
	/** Its own thing (`ownHere` of `entries`), kept while `entries` and the kinds stand. */
	own: OwnHere | undefined;
	/**
	 * Its own thing's Make rows, kept across re-reads that leave them equal (a make here re-reads its entries): what a
	 * view's `makes` are reused by.
	 */
	make: MakeRows | undefined;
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
 * What a commit's whole re-reads brought: every thing whose facts came with them (read in this operation: no keyed
 * read again), and those whose answered facts changed (asked like a keyed patch's).
 */
type Reread = { readonly brought: ReadonlySet<string>; readonly renamed: ReadonlySet<string> };

/**
 * One attached group view (`GroupAccess`; the group presence widened to the whole of `Group`'s admission): what
 * `caller` may do with group `group`; the workspaces it looked at to find out (kept while it is attached), and what it
 * told last.
 */
type GroupView = {
	readonly group: string;
	readonly caller: Caller;
	readonly observer: FollowObserver<unknown>;
	/**
	 * The workspaces whose change can change its answer, from its last look (indexed in `#groupViewsAt` while
	 * attached): the managing workspace it asked; for a presence it found, where it found it; for none found, every
	 * meeting.
	 */
	loaded: ReadonlySet<string>;
	/**
	 * Where the group can be present for the caller (the meetings of their lines), when its last answer came from
	 * looking there; kept so a commit touching only workspaces looks there again with no read; `undefined` otherwise.
	 */
	meetings: ReadonlySet<string> | undefined;
	/** The workspace whose Manage people makes the caller the group's manager (a workspace-managed group's). */
	managing: string | undefined;
	/**
	 * What a commit must touch to change its answer, besides those workspaces: the group's party key, the caller's, its
	 * person's id and their groups' keys at the last look (indexed in `#groupViewsOf` while attached).
	 */
	keys: ReadonlySet<string>;
	last: GroupAccess;
};

/** One op of a followed value's change (Chord's delta op; its module is not part of the API). */
type Op = Extract<Parameters<FollowObserver<unknown>["advance"]>[0], { readonly kind: "value" }>["ops"][number];

/**
 * How many unwatched workspaces and persons are kept before they are forgotten: an eviction threshold (what is
 * forgotten is read again when asked), so a burst of questions about many workspaces holds no memory for long.
 */
const KEEP_UNWATCHED = 1000;

const NO_ANSWERS: Answers = {};

/** No thing: what `#ensure` answers when its loads renamed nothing. */
const NO_THINGS: ReadonlySet<string> = new Set();
/** No workspace: what a group view has loaded before its first answer. */
const NO_WORKSPACES: ReadonlySet<string> = new Set();
/** No party key: what a group view must be told of before its first answer. */
const NO_KEYS: ReadonlySet<string> = new Set();

/** The access index of one store object: `attach` for `Gives`, `commit` for the store's transactions. */
export class AccessIndex {
	readonly #reader: Reader;
	readonly #kinds: () => KindsLookup;
	/** Builds the make catalog from the kinds and workspace kinds now (`catalogChanged`, `kindsChanged`). */
	readonly #makeCatalog: () => MakeCatalog;
	/** The make catalog the answers are computed with: built at its first use, replaced when what it reads changed. */
	#catalog: MakeCatalog | undefined;
	/** The store attempt's context: what a commit's re-read and a recovery run under, never a caller's. */
	readonly #context: Context;
	readonly #keepUnwatched: number;
	#forgetWhenAbove: number;
	/** How many views there were at the last sweep: once half of them went, the next attach sweeps. */
	#viewsAtSweep = 0;
	readonly #workspaces = new Map<string, Loaded>();
	readonly #persons = new Map<string, PersonEntries>();
	readonly #facts = new FactsMap();
	readonly #views = new Set<View>();
	readonly #viewsAt = new Map<string, Set<View>>();
	readonly #viewsOf = new Map<string, Set<View>>();
	readonly #groupViews = new Set<GroupView>();
	/** The group views by a workspace they looked at. */
	readonly #groupViewsAt = new Map<string, Set<GroupView>>();
	/** The group views by a key a commit touches (`GroupView.keys`). */
	readonly #groupViewsOf = new Map<string, Set<GroupView>>();
	#queue: Promise<unknown> = Promise.resolve();
	#closed = false;

	/**
	 * An index over `reader`, the kinds read through `kinds` at each computation, its own work after commits under
	 * `context` (the store attempt's).
	 */
	constructor(
		reader: Reader,
		kinds: () => KindsLookup,
		makeCatalog: () => MakeCatalog,
		context: Context,
		keepUnwatched = KEEP_UNWATCHED,
	) {
		this.#reader = reader;
		this.#kinds = kinds;
		this.#makeCatalog = makeCatalog;
		this.#context = context;
		this.#keepUnwatched = keepUnwatched;
		this.#forgetWhenAbove = keepUnwatched;
	}

	/**
	 * Whether it still follows the store: once its store attempt is ending (its context aborted, a reload) or ended,
	 * nothing attaches to it any more; a watcher waits for the next attempt's index instead.
	 */
	get open(): boolean {
		return !this.#closed && this.#context.abortSignal?.aborted !== true;
	}

	/**
	 * Attaches `observer` to what `workspace` gives `caller`: loads what that needs, answers the answers now, and
	 * tells the observer each changed value from then on, until `detach`. `undefined` once it closed.
	 */
	attach(
		workspace: string,
		caller: Caller,
		observer: FollowObserver<unknown>,
		context: Context,
	): Promise<Attachment | undefined> {
		if (!this.open) return Promise.resolve(undefined);
		return this.#run(async () => {
			if (!this.open) return undefined;
			this.#sweep();
			await this.#ensure(workspace, context);
			if (caller.kind === "person") await this.#ensurePerson(caller.person, context);
			// Closed while it loaded: the close's sweep has passed, nothing may attach behind it.
			if (this.#closed) return undefined;
			const view: View = { workspace, caller, observer, last: NO_ANSWERS, makes: undefined };
			view.last = this.#answers(view, context);
			this.#views.add(view);
			addTo(this.#viewsAt, workspace, view);
			if (caller.kind === "person") addTo(this.#viewsOf, caller.person, view);
			context.telemetry.metrics?.counter("things.access.attaches").add(1);
			return { value: view.last, detach: () => this.#detach(view) };
		});
	}

	/**
	 * Runs `transaction`, one commit of the store that says what it wrote to in `touched`, one at a time with every
	 * other operation, then follows it (the patch rule, above); answers what the transaction answers once the changed
	 * views were told. Its wait in the queue, its commit and the index's work are timed apart (`things.store.wait`,
	 * `things.store.commit`, `things.access.adopt`).
	 */
	commit<R>(transaction: (touched: Touched) => Promise<R>): Promise<R> {
		const queued = performance.now();
		return this.#run(() => this.#committed(transaction, queued));
	}

	/**
	 * `transaction` as `commit` runs it, if `allowed` (asked first, in the same operation: what it reads through `asks`
	 * cannot change before the write); else what `refused` answers or throws. A check and its write as one (linking's
	 * check of where the thing comes from).
	 */
	commitIf<R>(
		allowed: (asks: Asks) => Promise<boolean>,
		transaction: (touched: Touched) => Promise<R>,
		refused: () => R,
	): Promise<R> {
		return this.#run(async () => {
			const asks: Asks = {
				offered: (workspace, candidates, caller, context) => this.#offered(workspace, candidates, caller, context),
				answer: (workspace, thing, caller, context) => this.#answer(workspace, thing, caller, context),
				available: async (workspace, thing, context) => {
					await this.#ensure(workspace, context);
					return this.#accessOf(workspace, context).things.has(thing);
				},
				mayChange: async (group, caller, context) => {
					if (caller.kind === "server") return true;
					const managedBy = await this.#reader.group(group, context);
					return managedBy !== undefined && (await this.#manages(managedBy, caller, new Set(), context));
				},
			};
			try {
				if (!(await allowed(asks))) return refused();
				return await this.#committed(transaction, performance.now());
			} finally {
				// The check may have loaded what no view keeps (a one-shot read): the budget holds for it too.
				this.#sweep();
			}
		});
	}

	/** `commit`'s work, inside the queue (`queued`: when it was asked for). */
	async #committed<R>(transaction: (touched: Touched) => Promise<R>, queued: number): Promise<R> {
		const touched: Touched = { workspaces: new Set(), persons: new Set(), facts: new Set(), parties: new Set() };
		const started = performance.now();
		const metrics = this.#context.telemetry.metrics;
		metrics?.histogram("things.store.wait").record(started - queued);
		const result = await transaction(touched);
		metrics?.histogram("things.store.commit").record(performance.now() - started);
		const adopting = performance.now();
		await this.#adopt(touched);
		metrics?.histogram("things.access.adopt").record(performance.now() - adopting);
		return result;
	}

	/**
	 * The kinds changed (a plugin loaded, reloaded or removed): `install` puts the new kinds in place, inside the
	 * queue, so every operation runs with one snapshot of them; then every loaded workspace is read again (its grants'
	 * ticks read anew through `tickMapping`), every result computed again, every view asked.
	 */
	kindsChanged(install: () => void): Promise<void> {
		return this.#run(async () => {
			install();
			this.#catalog = undefined;
			if ((await this.#reread(new Set(this.#workspaces.keys()), new Set())) === undefined) return;
			for (const loaded of this.#workspaces.values()) {
				loaded.access = undefined;
				loaded.own = undefined;
			}
			this.#ask(this.#views);
		});
	}

	/**
	 * The registered workspace kinds changed (a plugin loaded, reloaded or removed): the make catalog is built again, in
	 * the queue; only when what `makes` and `info.app` read of it differs (field by field) does it replace the one in
	 * use and every view is asked (each workspace's own answer: nothing is read again).
	 */
	catalogChanged(): Promise<void> {
		return this.#run(async () => {
			const next = this.#makeCatalog();
			if (this.#catalog !== undefined && sameCatalog(this.#catalog, next)) return;
			this.#catalog = next;
			this.#ask(this.#views);
		});
	}

	/**
	 * The answer `caller` gets for `thing` in `workspace` now, loading what that needs (`undefined`: nothing), one at a
	 * time with every other operation: not live (`Things.answerOf`).
	 */
	answer(workspace: string, thing: string, caller: Caller, context: Context): Promise<Answer | undefined> {
		return this.#run(async () => {
			try {
				return await this.#answer(workspace, thing, caller, context);
			} finally {
				// A one-shot read loads what no view keeps: the budget holds for it as for an attach.
				this.#sweep();
			}
		});
	}

	/**
	 * Forgets what no view keeps once the loaded workspaces and persons pass the budget, or once many views went since
	 * the last sweep (a burst of holds released): at the boundary of every operation that loads.
	 */
	#sweep(): void {
		const loaded = this.#workspaces.size + this.#persons.size;
		if (loaded > this.#forgetWhenAbove || this.#viewCount() * 2 < this.#viewsAtSweep) this.forgetUnwatched();
	}

	/** How many views are attached, of both kinds: a burst of them released lets the next sweep forget. */
	#viewCount(): number {
		return this.#views.size + this.#groupViews.size;
	}

	/** What the picker offers `caller` (`Offered`), one operation in the queue: not live. */
	offered(
		workspace: string | undefined,
		candidates: Iterable<string>,
		caller: Caller,
		context: Context,
	): Promise<ReadonlySet<string>> {
		return this.#run(async () => {
			try {
				return await this.#offered(workspace, candidates, caller, context);
			} finally {
				// A one-shot read loads what no view keeps: the budget holds for it as for an attach.
				this.#sweep();
			}
		});
	}

	/**
	 * Attaches `observer` to what `caller` may do with group `group` (`GroupAccess`): loads what that needs, answers it
	 * now, and tells each change from then on until `detach`; `undefined` once closed.
	 */
	attachGroup(
		group: string,
		caller: Caller,
		observer: FollowObserver<unknown>,
		context: Context,
	): Promise<GroupAttachment | undefined> {
		if (!this.open) return Promise.resolve(undefined);
		return this.#run(async () => {
			if (!this.open) return undefined;
			this.#sweep();
			const view: GroupView = {
				group,
				caller,
				observer,
				loaded: NO_WORKSPACES,
				meetings: undefined,
				managing: undefined,
				keys: NO_KEYS,
				last: "none",
			};
			await this.#groupAccess(view, context);
			if (this.#closed) return undefined;
			this.#groupViews.add(view);
			this.#indexGroupView(view);
			context.telemetry.metrics?.counter("things.access.attaches").add(1);
			return { value: view.last, detach: () => this.#detachGroup(view) };
		});
	}

	/** Stops group view `view`. */
	#detachGroup(view: GroupView): void {
		if (!this.#groupViews.delete(view)) return;
		this.#unindexGroupView(view);
	}

	/** Files `view` under the workspaces it looked at and the keys a commit must touch to change it. */
	#indexGroupView(view: GroupView): void {
		for (const at of view.loaded) addTo(this.#groupViewsAt, at, view);
		for (const key of view.keys) addTo(this.#groupViewsOf, key, view);
	}

	/** Takes `view` out of both indexes. */
	#unindexGroupView(view: GroupView): void {
		for (const at of view.loaded) removeFrom(this.#groupViewsAt, at, view);
		for (const key of view.keys) removeFrom(this.#groupViewsOf, key, view);
	}

	/** Drops every workspace with no view at or below it and every person nobody watches as. */
	forgetUnwatched(): void {
		const keep = new Set<string>();
		const persons = new Set(this.#viewsOf.keys());
		for (const view of this.#groupViews) if (view.caller.kind === "person") persons.add(view.caller.person);
		for (const watched of [...this.#viewsAt.keys(), ...this.#groupViewsAt.keys()]) {
			for (let at = watched; at !== "" && !keep.has(at); at = this.#workspaces.get(at)?.entries?.parent ?? "") {
				keep.add(at);
			}
		}
		for (const [id, loaded] of this.#workspaces) {
			if (keep.has(id)) continue;
			this.#workspaces.delete(id);
			if (loaded.entries !== undefined) this.#facts.release(loaded.entries.links.keys());
		}
		for (const id of this.#persons.keys()) if (!persons.has(id)) this.#persons.delete(id);
		this.#forgetWhenAbove = this.#workspaces.size + this.#persons.size + this.#keepUnwatched;
		this.#viewsAtSweep = this.#viewCount();
	}

	/** What is in memory: the loaded workspaces, persons and thing facts, and the views of both kinds attached. */
	loaded(): { readonly workspaces: number; readonly persons: number; readonly facts: number; readonly views: number } {
		return {
			workspaces: this.#workspaces.size,
			persons: this.#persons.size,
			facts: this.#facts.size,
			views: this.#views.size + this.#groupViews.size,
		};
	}

	/**
	 * The store object ended: no later commit reaches this index, so every observer is ended `failed` (its `Gives`
	 * attaches again to the index of the store's next attempt) and nothing more is attached.
	 */
	close(): void {
		this.#closed = true;
		this.#endViews(new ChordError({ code: "unavailable", message: "things: the access index closed" }));
	}

	/** Runs `operation` after every one queued before it (a commit too, after the index closed). */
	#run<T>(operation: () => Promise<T>): Promise<T> {
		const run = this.#queue.then(operation);
		// The queue keeps no result: an attachment's answers stay only while a view keeps them.
		this.#queue = run.then(
			() => undefined,
			() => undefined,
		);
		return run;
	}

	/** Follows a commit that wrote `touched` (the patch rule); nothing once closed (no view is left to tell). */
	async #adopt(touched: Touched): Promise<void> {
		if (this.#closed) return;
		if (touched.workspaces.size + touched.persons.size + touched.facts.size + touched.parties.size === 0) return;
		const loaded = new Set([...touched.workspaces].filter((id) => this.#workspaces.has(id)));
		// What the whole re-reads brought: their things' facts, read in this operation, and which of them an answer
		// carries changed (a renamed thing linked in a re-read workspace), told like a keyed patch's (decision 176).
		const reread = await this.#reread(loaded, touched.persons);
		if (reread === undefined) return;
		const patched = await this.#patch(touched.facts, reread);
		if (patched === undefined) return;
		const asked = new Set<View>();
		for (const [id, loaded] of this.#workspaces) {
			const dropped = this.#isAtOrBelow(id, touched.workspaces);
			if (dropped) loaded.access = undefined;
			if (dropped || this.#isAtOrBelow(id, patched)) for (const view of this.#viewsAt.get(id) ?? []) asked.add(view);
		}
		for (const id of touched.persons) for (const view of this.#viewsOf.get(id) ?? []) asked.add(view);
		this.#ask(asked);
		await this.#askGroups(touched);
	}

	/**
	 * Asks again the group views a commit can change, found through their indexes: one whose person, party, group or
	 * one of the person's groups the commit touched, or one that looked at a touched workspace or one below it; tells a
	 * changed one.
	 */
	async #askGroups(touched: Touched): Promise<void> {
		// A view whose keys the commit touched is looked at anew; one only whose workspaces it touched, again where its
		// caller and group meet (those did not change).
		const byKeys = new Set<GroupView>();
		for (const key of [...touched.persons, ...touched.parties]) {
			for (const view of this.#groupViewsOf.get(key) ?? []) byKeys.add(view);
		}
		const byWorkspaces = new Set<GroupView>();
		if (touched.workspaces.size > 0) {
			for (const [at, views] of this.#groupViewsAt) {
				if (this.#isAtOrBelow(at, touched.workspaces)) for (const view of views) byWorkspaces.add(view);
			}
		}
		for (const view of new Set([...byKeys, ...byWorkspaces])) {
			if (!this.#groupViews.has(view)) continue;
			const before = view.last;
			this.#unindexGroupView(view);
			try {
				// The managing workspace touched: the manager check comes first, so everything is looked at anew.
				const managing = view.managing !== undefined && this.#isAtOrBelow(view.managing, touched.workspaces);
				const meetings = view.meetings;
				if (!byKeys.has(view) && !managing && meetings !== undefined) {
					const looked = new Set<string>();
					if (view.managing !== undefined) looked.add(view.managing);
					view.loaded = looked;
					await this.#presentAmong(view, meetings, looked, this.#context);
				} else await this.#groupAccess(view, this.#context);
			} catch (error) {
				this.#recover(error);
				return;
			}
			// Released (or the index closed) while it was read: it stays out of the indexes and is told nothing.
			if (!this.#groupViews.has(view)) continue;
			this.#indexGroupView(view);
			if (view.last === before) continue;
			try {
				view.observer.advance(
					{ kind: "value", value: view.last, ops: [["r", view.last]], retired: false },
					this.#context,
				);
			} catch (error) {
				reportError("things: a watcher of the access index failed", error, this.#context);
			}
		}
	}

	/**
	 * What `view`'s caller may do with its group now (target §10): the manager check (an owner for a `people`-managed
	 * group; Manage people at the managing workspace itself for a workspace-managed one; nobody here for one a share, a
	 * provider or a plugin manages) gives `change`; a manager, an owner, a member, or a person the group is present for
	 * may `see`. The group is present for the caller somewhere only if it is where their lines meet (the picker's rule,
	 * `meetings`: keyed reads of their lines), so only those are loaded. Records the workspaces it looked at.
	 */
	async #groupAccess(view: GroupView, context: Context): Promise<void> {
		const { group, caller } = view;
		const looked = new Set<string>();
		const target = partyKey({ kind: "group", group });
		const keys = new Set([target]);
		view.loaded = looked;
		view.meetings = undefined;
		view.managing = undefined;
		view.keys = keys;
		view.last = "none";
		const managedBy = await this.#reader.group(group, context);
		if (managedBy === undefined || caller.kind === "server") return;
		keys.add(partyKey(caller));
		const entries = caller.kind === "person" ? await this.#person(caller.person, context) : undefined;
		if (caller.kind === "person") keys.add(caller.person);
		for (const { party } of entries?.groups ?? []) keys.add(party);
		if (managedBy.kind === "workspace") view.managing = managedBy.workspace;
		if (await this.#manages(managedBy, caller, looked, context)) {
			view.last = "change";
			return;
		}
		if (entries === undefined || caller.kind !== "person") return;
		if (entries.owner || entries.groups.some(({ party }) => party === target)) {
			view.last = "see";
			return;
		}
		const parties = [partyKey(caller), ...entries.groups.map(({ party }) => party)];
		const meetings = await this.#reader.meetings(parties, target, context);
		view.meetings = meetings;
		await this.#presentAmong(view, meetings, looked, context);
	}

	/**
	 * Looks for the group's presence for `view`'s caller where they meet (`meetings`): `see` at the first that counts
	 * them present with the group present, indexed under that one only (a change there or above is what can end it);
	 * else `none`, indexed under every meeting.
	 */
	async #presentAmong(
		view: GroupView,
		meetings: ReadonlySet<string>,
		looked: Set<string>,
		context: Context,
	): Promise<void> {
		const target = partyKey({ kind: "group", group: view.group });
		for (const at of meetings) {
			await this.#ensure(at, context);
			const access = this.#accessOf(at, context);
			if (access.present.has(target) && this.#counted(access, view.caller) !== NOBODY) {
				looked.add(at);
				view.last = "see";
				return;
			}
		}
		for (const at of meetings) looked.add(at);
		view.last = "none";
	}

	/**
	 * The manager check (target §10): for a workspace-managed group, Manage people at the managing workspace itself;
	 * for one `people` manage, an owner; for a share's, a provider's or a plugin's, nobody here. Notes what it looked at.
	 */
	async #manages(managedBy: ManagedBy, caller: Caller, looked: Set<string>, context: Context): Promise<boolean> {
		switch (managedBy.kind) {
			case "workspace":
				return this.#managesPeopleAt(managedBy.workspace, caller, looked, context);
			case "people":
				return caller.kind === "person" && (await this.#person(caller.person, context)).owner;
			default:
				return false;
		}
	}

	/** Whether `caller` holds Manage people at `workspace` itself (its own answer there), noting what it looked at. */
	async #managesPeopleAt(workspace: string, caller: Caller, looked: Set<string>, context: Context): Promise<boolean> {
		looked.add(workspace);
		const own = await this.#answer(workspace, workspace, caller, context);
		return own?.ticks.includes("managePeople") === true;
	}

	/** Person `person`'s entries, loaded once. */
	async #person(person: string, context: Context): Promise<PersonEntries> {
		await this.#ensurePerson(person, context);
		return this.#persons.get(person)!;
	}

	/** `Offered`'s work, inside the queue (the caller's operation keeps the budget at its boundary). */
	async #offered(
		workspace: string | undefined,
		candidates: Iterable<string>,
		caller: Caller,
		context: Context,
	): Promise<ReadonlySet<string>> {
		if (caller.kind === "person") await this.#ensurePerson(caller.person, context);
		const parties = new Set<string>();
		const add = (access: WorkspaceAccess) => {
			for (const party of access.present) if (!access.hidden.has(party)) parties.add(party);
		};
		if (workspace !== undefined) {
			await this.#ensure(workspace, context);
			add(this.#accessOf(workspace, context));
		}
		for (const at of candidates) {
			await this.#ensure(at, context);
			const access = this.#accessOf(at, context);
			if (this.#counted(access, caller) !== NOBODY) add(access);
		}
		return parties;
	}

	/**
	 * The patch rule's keyed reads: each thing of `things` the facts map holds is read by key and its entry replaced
	 * when it changed, but those `reread` brought (read in this operation already). Answers the loaded workspaces
	 * linking a thing whose answered facts changed either way (`undefined`: a read failed, and the index started over):
	 * a count alone asks nothing.
	 */
	async #patch(things: ReadonlySet<string>, reread: Reread): Promise<ReadonlySet<string> | undefined> {
		const changed = new Set(reread.renamed);
		try {
			for (const thing of things) {
				if (reread.brought.has(thing) || this.#facts.get(thing) === undefined) continue;
				if (this.#facts.patch(thing, await this.#reader.facts(thing, this.#context))) changed.add(thing);
			}
		} catch (error) {
			this.#recover(error);
			return undefined;
		}
		const linking = new Set<string>();
		if (changed.size === 0) return linking;
		for (const [id, { entries }] of this.#workspaces) {
			if (entries === undefined) continue;
			for (const thing of changed) if (entries.links.has(thing)) linking.add(id);
		}
		return linking;
	}

	/**
	 * Reads the entries of the loaded `workspaces` (with the ancestors of one made since it was asked about) and of the
	 * loaded ones of `persons` again; answers what the reads brought (`Reread`), `undefined` if a read failed (the
	 * index recovers, so nothing half read is asked).
	 */
	async #reread(workspaces: ReadonlySet<string>, persons: ReadonlySet<string>): Promise<Reread | undefined> {
		const brought = new Set<string>();
		const renamed = new Set<string>();
		try {
			for (const id of workspaces) {
				const loaded = this.#workspaces.get(id);
				if (loaded === undefined) continue;
				const before = loaded.entries;
				const read = await this.#reader.workspace(id, this.#context);
				// The new links counted first, then the old ones released: an entry both have is never dropped between.
				for (const thing of this.#facts.adopt(read.facts)) renamed.add(thing);
				for (const thing of read.facts.keys()) brought.add(thing);
				if (before !== undefined) this.#facts.release(before.links.keys());
				loaded.entries = read.entries;
				loaded.own = undefined;
				for (const thing of await this.#ensure(id, this.#context)) renamed.add(thing);
			}
			for (const id of persons) {
				if (this.#persons.has(id)) this.#persons.set(id, await this.#reader.person(id, this.#context));
			}
			return { brought, renamed };
		} catch (error) {
			this.#recover(error);
			return undefined;
		}
	}

	/**
	 * A re-read failed: what is in memory may be older than the disk, so it is all forgotten and every watcher ended
	 * `failed`; their `Gives` attach again and load what is on disk (admissions fail closed meanwhile).
	 */
	#recover(error: unknown): void {
		reportError("things: the access index could not read a change again; it starts over", error, this.#context);
		this.#workspaces.clear();
		this.#persons.clear();
		this.#facts.clear();
		this.#forgetWhenAbove = this.#keepUnwatched;
		this.#endViews(new ChordError({ code: "unavailable", message: "things: the access index starts over" }));
	}

	/** Ends every view's observer with `error`; the views go. */
	#endViews(error: ChordError): void {
		const views = [...this.#views, ...this.#groupViews];
		this.#views.clear();
		this.#viewsAt.clear();
		this.#viewsOf.clear();
		this.#groupViews.clear();
		this.#groupViewsAt.clear();
		this.#groupViewsOf.clear();
		for (const view of views) view.observer.end({ kind: "failed", error });
	}

	/**
	 * Loads `workspace` and its ancestors, each once, with the facts of the things they link; answers the things whose
	 * answered facts those reads changed (only a commit's re-read, `#reread`, can meet one: the map follows every
	 * commit).
	 */
	async #ensure(workspace: string, context: Context): Promise<ReadonlySet<string>> {
		let renamed: ReadonlySet<string> = NO_THINGS;
		for (let at = workspace; at !== ""; ) {
			let loaded = this.#workspaces.get(at);
			if (loaded === undefined) {
				const read = await this.#reader.workspace(at, context);
				const changed = this.#facts.adopt(read.facts);
				// Allocated only when a load changed an answered fact (only a commit's re-read can meet one).
				if (changed.size > 0) renamed = new Set([...renamed, ...changed]);
				loaded = { entries: read.entries, access: undefined, own: undefined, make: undefined };
				this.#workspaces.set(at, loaded);
			}
			at = loaded.entries?.parent ?? "";
		}
		return renamed;
	}

	/** Loads person `person`, once. */
	async #ensurePerson(person: string, context: Context): Promise<void> {
		if (!this.#persons.has(person)) this.#persons.set(person, await this.#reader.person(person, context));
	}

	/** Stops `view`. */
	#detach(view: View): void {
		if (!this.#views.delete(view)) return;
		removeFrom(this.#viewsAt, view.workspace, view);
		if (view.caller.kind === "person") removeFrom(this.#viewsOf, view.caller.person, view);
	}

	/**
	 * Asks each of `views` again and tells its observer a changed answer; a view detached meanwhile (by another's
	 * observer) is not told, and an observer that throws is reported without keeping the others from being told.
	 */
	#ask(views: ReadonlySet<View>): void {
		for (const view of [...views]) {
			if (!this.#views.has(view)) continue;
			// Each view asked computes its whole answers: counted, so a change that asks too many shows.
			this.#context.telemetry.metrics?.counter("things.access.asked").add(1);
			const answers = this.#answers(view, this.#context);
			if (answers === view.last) continue;
			const ops = opsBetween(view.last, answers);
			view.last = answers;
			try {
				view.observer.advance({ kind: "value", value: answers, ops, retired: false }, this.#context);
			} catch (error) {
				reportError("things: a watcher of the access index failed", error, this.#context);
			}
		}
	}

	/** `answer`'s work, inside the queue. */
	async #answer(workspace: string, thing: string, caller: Caller, context: Context): Promise<Answer | undefined> {
		await this.#ensure(workspace, context);
		if (caller.kind === "person") await this.#ensurePerson(caller.person, context);
		return this.#answerNow(workspace, thing, caller, context);
	}

	/** The answer `caller` (a person loaded) gets for `thing` in loaded workspace `workspace` now. */
	#answerNow(workspace: string, thing: string, caller: Caller, context: Context): Answer | undefined {
		const access = this.#accessOf(workspace, context);
		const everything = this.#everything(caller);
		const counted = everything ? NOBODY : this.#counted(access, caller);
		if (access.own?.id === thing) return this.#ownAnswer(workspace, access.own, caller, counted, context);
		const given = access.things.get(thing);
		if (given === undefined) return undefined;
		return this.#thingAnswer(thing, given, this.#depths(workspace), everything, counted, this.#kinds());
	}

	/**
	 * The answer for `thing`, available as `given` in a workspace whose ancestors are at `depths`: an owner's (and the
	 * server's) every tick for people (`everything`), anyone else's what `counted` gives; its name from the facts map.
	 */
	#thingAnswer(
		thing: string,
		given: ThingHere,
		depths: ReadonlyMap<string, number>,
		everything: boolean,
		counted: Counted,
		kinds: KindsLookup,
	): Answer | undefined {
		const depth = depths.get(given.at) ?? 0;
		// Every thing available in a loaded workspace is linked in a loaded one: the facts map has it.
		const facts = this.#facts.get(thing)!;
		return everything ? ownerAnswer(given.kind, kinds, depth, facts) : answerOf(given, counted, kinds, depth, facts);
	}

	/** How far above `workspace` (loaded, with its ancestors) each of them is: itself 0, its parent 1, ... */
	#depths(workspace: string): ReadonlyMap<string, number> {
		const depths = new Map<string, number>();
		for (let at = workspace, depth = 0; at !== ""; at = this.#workspaces.get(at)?.entries?.parent ?? "", depth++) {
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
			put(thing, this.#thingAnswer(thing, given, depths, owner, counted, kinds));
		if (access.own !== undefined)
			put(access.own.id, this.#ownAnswer(view.workspace, access.own, caller, counted, context, view));
		return same && size === Object.keys(last).length ? last : answers;
	}

	/**
	 * `caller`'s answer on workspace `workspace`'s own thing (`own`), `counted` there: an owner's and the server's every
	 * workspace tick, anyone else's as their parties give it, present or not let in; with the workspaces above it they
	 * are present in (item 96), what they may make there (reused from `view`'s last while its basis stands), whether it
	 * is archived, and the app it inherits.
	 */
	#ownAnswer(
		workspace: string,
		own: OwnHere,
		caller: Caller,
		counted: Counted,
		context: Context,
		view?: View,
	): Answer | undefined {
		const kinds = this.#kinds();
		const everything = this.#everything(caller);
		const entries = this.#workspaces.get(workspace)!.entries!;
		const answer = everything ? ownerOwnAnswer(own.kind, kinds, entries) : ownAnswerOf(own, counted, kinds, entries);
		if (answer === undefined) return undefined;
		const catalog = this.#catalogNow();
		const makes = everything
			? catalog.ownerMakes(entries.kind)
			: this.#makes(own, caller, counted, entries.kind, catalog, context, view);
		// Up the loaded path, once: the workspaces above the caller is present in (item 96), and the inherited app.
		const above: string[] = [];
		const path: PathStep[] = [{ id: workspace, kind: entries.kind, present: true }];
		for (let at = entries.parent; at !== ""; ) {
			const line = this.#workspaces.get(at)!.entries!;
			const present = everything || this.#counted(this.#accessOf(at, context), caller).parties.length > 0;
			if (present) above.push(at);
			path.push({ id: at, kind: line.kind, present });
			at = line.parent;
		}
		const archived = this.#accessOf(workspace, context).archived;
		return { ...answer, above, makes, archived, app: appOf(path, catalog) };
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
		context: Context,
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
		const makes = makesOf(own.make, counted.parties, counted.named, maker, here, catalog);
		if (view !== undefined) view.makes = { make: own.make, counted, catalog, makes };
		context.telemetry.metrics?.counter("things.access.makes").add(1);
		return makes;
	}

	/** The make catalog in use, built at its first use (see `membersChanged`). */
	#catalogNow(): MakeCatalog {
		this.#catalog ??= this.#makeCatalog();
		return this.#catalog;
	}

	/** Whether `caller` gets everything available (items 78, 99): an owner, or the server (trusted server code). */
	#everything(caller: Caller): boolean {
		return caller.kind === "server" || (caller.kind === "person" && this.#persons.get(caller.person)?.owner === true);
	}

	/** Rule 4: whom `caller` counts as in a workspace with `access`. */
	#counted(access: WorkspaceAccess, caller: Caller): Counted {
		switch (caller.kind) {
			case "person":
				return personCounts(access, partyKey(caller), this.#persons.get(caller.person)!);
			case "agent":
				return agentCounts(access, partyKey(caller));
			case "server":
				return NOBODY;
		}
	}

	/** What workspace `id` (loaded, with its ancestors) ends up with: computed from the parent's, kept. */
	#accessOf(id: string, context: Context): WorkspaceAccess {
		const loaded = this.#workspaces.get(id)!;
		if (loaded.access !== undefined) return loaded.access;
		const own = loaded.entries;
		// A workspace that does not exist, or whose line above is cut (a removal under way), gives nothing.
		if (own === undefined) loaded.access = GONE;
		else {
			const above = own.parent === "" ? ABOVE_THE_ROOT : this.#accessOf(own.parent, context);
			const kinds = this.#kinds();
			loaded.own ??= this.#ownHere(loaded, own, kinds);
			loaded.access = accessHere(above, own, kinds, loaded.own);
			context.telemetry.metrics?.counter("things.access.computes").add(1);
		}
		return loaded.access;
	}

	/** `loaded`'s own thing from its entries `own`, its Make rows kept when they equal those it had (`Loaded.make`). */
	#ownHere(loaded: Loaded, own: WorkspaceEntries, kinds: KindsLookup): OwnHere {
		const rows = makeRowsOf(own.ownTicks);
		if (loaded.make === undefined || !sameMakeRows(loaded.make, rows)) loaded.make = rows;
		return ownHere(own, kinds, loaded.make);
	}

	/** Whether loaded workspace `id` is one of `above` or below one (its ancestors are loaded too). */
	#isAtOrBelow(id: string, above: ReadonlySet<string>): boolean {
		if (above.size === 0) return false;
		for (let at = id; at !== ""; at = this.#workspaces.get(at)?.entries?.parent ?? "") if (above.has(at)) return true;
		return false;
	}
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
