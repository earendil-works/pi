// The World's open views (target §14, "Views"; their flush as the World page proved it): each spec's view
// opened once and shared by every screen showing it, filed by scope (those right in a workspace, those under it) and by
// viewer, and kept current commit by commit. It classifies no commit: each changed row of each table maps to "re-check
// these rows in these views":
// - a workspace line: that row, in the views whose scope can hold it (found by walking its path's ancestors) and that
//   select its kind; a view reading no changed field only takes the new record in the old one's slot; a line's
//   `showsPeople` (and its removal, its cut) is also a change of who is present at it, below; a rename changes the
//   names places are ordered by: a container's, every row's below it (the views ordering by places are built again),
//   another's, the things linked there (those rows checked again); a move changes every scope (rare: built again);
// - a link or a thing: the thing's row at that link, in the views covering the workspace;
// - a member or a people switch at W: in the views of the viewers it concerns (by party key; everyone's and the
//   agents': every viewer), the rows at and under W checked again; a view at or below W, or W a container, is marked
//   stale and built again after the commit, off its path;
// - a tick row on a thing at its link: that row in the owners' views (what an owner keeps there);
// - a group membership, a group, a person: that viewer's parties read again, their views stale;
// - a mark: its person's own copy (what comparisons read), and that row in their views that read the mark.
// The caches' listeners only buffer; `flush` (once a commit resolved) maps the rows and settles each touched view once,
// with the rows and marks as they were before (`Befores`: where a view finds them).

import { type CachedChange, type Context, invalid, reportError, type TableItem } from "@earendil-works/p4/v1";
import type {
	Caches,
	GroupLine,
	LinkLine,
	MarkLine,
	MemberLine,
	SwitchLine,
	ThingLine,
	TickLine,
	WorkspaceLine,
} from "./caches.ts";
import type { Mark, MarkValue } from "./marks.ts";
import {
	type Befores,
	type Candidate,
	conditionsOf,
	join,
	type Resolved,
	View,
	type ViewerState,
	type WorldReads,
} from "./world-view.ts";
import type { ViewSpec } from "./world-view-spec.ts";

/** What the views read of the World besides `WorldReads`: the kinds a spec selects, the declared marks. */
export type ViewsWorld = Omit<WorldReads, "pathNames" | "knownNames"> & {
	/** The workspace kinds and thing kinds `of` selects now (every one, an interface's, or those named). */
	kindsOf(of: ViewSpec["of"]): { readonly lines: ReadonlySet<string>; readonly things: ReadonlySet<string> };
	/** The declared marks now. */
	marks(): ReadonlyMap<string, TableItem<Mark>>;
	/** Whether person `person` is an owner now. */
	isOwner(person: string): boolean;
	/** The party keys of person `person` now (their person, their groups). */
	partiesOf(person: string): readonly string[];
};

/** The buffered changes since the last flush, per table, by row key (first before, last after). */
type Buffer = {
	readonly lines: Map<string | number, CachedChange<WorkspaceLine>>;
	readonly things: Map<string | number, CachedChange<ThingLine>>;
	readonly links: Map<string | number, CachedChange<LinkLine>>;
	readonly members: Map<string | number, CachedChange<MemberLine>>;
	readonly switches: Map<string | number, CachedChange<SwitchLine>>;
	readonly ticks: Map<string | number, CachedChange<TickLine>>;
	readonly marks: Map<string | number, CachedChange<MarkLine>>;
	readonly persons: Set<string>;
	readonly groups: Map<string | number, CachedChange<GroupLine>>;
};

/** The open views of one World. */
export class Views implements WorldReads {
	readonly c: Caches;
	readonly #w: ViewsWorld;
	readonly #context: Context;
	readonly #views = new Set<View>();
	readonly #byId = new Map<string, View>();
	/** Views by scope: right in it (`here`), and under it (`below`, `everything`). */
	readonly #here = new Map<string, Set<View>>();
	readonly #deep = new Map<string, Set<View>>();
	readonly #byViewer = new Map<string, Set<View>>();
	readonly #viewers = new Map<string, ViewerState>();
	/** The viewers by each of their party keys: what a change of a party's presence or a group concerns, by key. */
	readonly #viewersOf = new Map<string, Set<ViewerState>>();
	/** The path names of workspaces holding others (a leaf's are its parent's and its own name, not kept). */
	readonly #paths = new Map<string, string>();
	readonly #stale = new Set<View>();
	/** The views ordering by places (`group` or a text sort `where`): a container's rename builds them again. */
	readonly #placeReaders = new Set<View>();
	#draining = false;
	readonly #idle: (() => void)[] = [];
	#buffer: Buffer = emptyBuffer();
	/** The key its line reads take, reused (a cached table's `get` reads its key and keeps nothing). */
	readonly #lineKey = { workspace: "" };
	/** The caches' feeds it listens to, released when the World closes. */
	readonly #unsubscribe: (() => void)[] = [];

	constructor(c: Caches, world: ViewsWorld, context: Context) {
		this.c = c;
		this.#w = world;
		this.#context = context;
		const into =
			<R>(map: (b: Buffer) => Map<string | number, CachedChange<R>>) =>
			(changes: readonly CachedChange<R>[]) => {
				if (this.#views.size === 0) return;
				const buffered = map(this.#buffer);
				for (const change of changes) {
					const earlier = buffered.get(change.key);
					if (earlier === undefined) buffered.set(change.key, change);
					// Made and gone again before a flush: no change at all.
					else if (earlier.before === undefined && change.after === undefined) buffered.delete(change.key);
					else buffered.set(change.key, { ...change, before: earlier.before });
				}
			};
		this.#unsubscribe.push(
			c.workspaces.subscribe(into((b) => b.lines)),
			c.things.subscribe(into((b) => b.things)),
			c.links.subscribe(into((b) => b.links)),
			c.members.subscribe(into((b) => b.members)),
			c.switches.subscribe(into((b) => b.switches)),
			c.ticks.subscribe(into((b) => b.ticks)),
			c.marks.subscribe(into((b) => b.marks)),
			c.groups.subscribe(into((b) => b.groups)),
			c.persons.subscribe((changes) => {
				for (const { before, after } of changes) this.#buffer.persons.add((after ?? before)!.person);
			}),
			c.groupMembers.subscribe((changes) => {
				for (const { before, after } of changes) this.#buffer.persons.add((after ?? before)!.person);
			}),
		);
	}

	seesLine(state: ViewerState, line: WorkspaceLine): boolean {
		return this.#w.seesLine(state, line);
	}

	ownerSeesLink(state: ViewerState, row: ThingLine, workspace: string): boolean {
		return this.#w.ownerSeesLink(state, row, workspace);
	}

	summaryOf(kind: string) {
		return this.#w.summaryOf(kind);
	}

	isLeaf(kind: string): boolean {
		return this.#w.isLeaf(kind);
	}

	/** The names from below the root down to `workspace` (memoized for workspaces holding others). */
	pathNames(workspace: string): string {
		const known = this.#paths.get(workspace);
		if (known !== undefined) return known;
		this.#lineKey.workspace = workspace;
		const line = this.c.workspaces.get(this.#lineKey);
		if (line === undefined) return "";
		// A root's names are none (the names start below it).
		const names = line.parent === "" ? "" : join(this.pathNames(line.parent), line.name);
		if (this.c.workspaces.index("children").get(workspace).size > 0) this.#paths.set(workspace, names);
		return names;
	}

	knownNames(workspace: string): string | undefined {
		return this.#paths.get(workspace);
	}

	/**
	 * The view of spec `spec` under key `id` (the spec's own text, made once by its caller): the open one, else one
	 * opened now, checked (`checkSpec`), built, filed by scope and viewer.
	 */
	open(id: string, spec: ViewSpec): View {
		const open = this.#byId.get(id);
		if (open !== undefined) return open;
		const resolved = this.#resolve(spec);
		const state = this.#viewer(spec.viewer);
		for (const name of resolved.marks.keys()) this.#readMarks(state, name);
		const view = new View(id, spec, resolved, state, this);
		view.build();
		this.#views.add(view);
		this.#byId.set(id, view);
		addTo(spec.depth === "here" ? this.#here : this.#deep, spec.under, view);
		addTo(this.#byViewer, view.state.key, view);
		if (view.reads.has("where")) this.#placeReaders.add(view);
		return view;
	}

	/** Closes `view` (its last screen went): its viewer goes with its last view. */
	close(view: View): void {
		if (!this.#views.delete(view)) return;
		this.#byId.delete(view.id);
		this.#stale.delete(view);
		this.#placeReaders.delete(view);
		removeFrom(view.spec.depth === "here" ? this.#here : this.#deep, view.spec.under, view);
		removeFrom(this.#byViewer, view.state.key, view);
		const state = view.state;
		const left = this.#byViewer.get(state.key);
		if (left === undefined) {
			this.#viewers.delete(state.key);
			for (const party of state.parties) removeFrom(this.#viewersOf, party, state);
		} else {
			// The marks no view of the viewer reads any more are dropped.
			for (const name of [...state.marks.keys()])
				if (![...left].some((other) => other.readsMark(name))) state.marks.delete(name);
		}
		if (this.#views.size === 0) {
			this.#paths.clear();
			this.#buffer = emptyBuffer();
		}
	}

	/** Closes every view and stops listening to the caches (the World closed with its store attempt). */
	closeAll(): void {
		for (const view of [...this.#views]) this.close(view);
		for (const unsubscribe of this.#unsubscribe.splice(0)) unsubscribe();
	}

	/**
	 * What a spec means changed (kinds, workspace kinds, interfaces' owners, declared marks, the summaries in use): every
	 * view resolved again (one a spec no longer resolves holds nothing, its observers told) and built again after the
	 * commit, off its path; until then its touches are dropped (`stale`).
	 */
	redeclared(): void {
		for (const view of this.#views) {
			let resolved: Resolved | undefined;
			try {
				resolved = this.#resolve(view.spec);
			} catch (error) {
				reportError(`things: view ${view.id} no longer resolves; it holds nothing`, error, this.#context);
			}
			view.redeclare(resolved);
			for (const name of view.resolved.marks.keys()) this.#readMarks(view.state, name);
			if (!view.stale) {
				view.stale = true;
				this.#stale.add(view);
			}
		}
		if (this.#stale.size > 0) this.#drain();
	}

	/** How many views are open, and the viewers, their parties' files, marks and path names kept for them. */
	held(): {
		readonly views: number;
		readonly viewers: number;
		readonly parties: number;
		readonly marks: number;
		readonly paths: number;
	} {
		let marks = 0;
		for (const state of this.#viewers.values()) for (const rows of state.marks.values()) marks += rows.size;
		return {
			views: this.#views.size,
			viewers: this.#viewers.size,
			parties: this.#viewersOf.size,
			marks,
			paths: this.#paths.size,
		};
	}

	/** Moves `view`'s `since` on (its screen's), its observers told. */
	moveSince(view: View, since: number): void {
		tell(view, view.setSince(since), this.#context);
	}

	/** Replaces `view`'s `keep` (its screen's open rows), its observers told. */
	keepOpen(view: View, keep: readonly string[]): void {
		tell(view, view.setKeep(keep), this.#context);
	}

	/** When every stale view is built again (at once when none is). */
	idle(): Promise<void> {
		if (!this.#draining && this.#stale.size === 0) return Promise.resolve();
		return new Promise((resolve) => this.#idle.push(resolve));
	}

	/** Every spec rule the types can't state, checked at open: the marks it names exist, its sort keys fit, its kinds. */
	#resolve(spec: ViewSpec): Resolved {
		const declared = this.#w.marks();
		const marks = new Map<string, Mark>();
		const need = (name: string) => {
			const mark = declared.get(name)?.value;
			if (mark === undefined) throw invalid("args", `things: no mark ${name}`);
			marks.set(name, mark);
		};
		for (const condition of conditionsOf(spec.where))
			if (condition.op === "mine" || condition.op === "before") need(condition.mark);
		for (const sort of spec.sort) if (sort.by === "mark") need(sort.mark);
		const texts = spec.sort.filter((sort) => sort.by === "name" || sort.by === "kind" || sort.by === "where");
		if (
			spec.sort.length - texts.length > 2 ||
			texts.length > 1 ||
			(texts.length === 1 && spec.sort.at(-1) !== texts[0])
		) {
			throw invalid("args", "things: a view sorts by at most two numbers, then at most one text");
		}
		const { lines, things } = this.#w.kindsOf(spec.of);
		const owner = spec.viewer.kind === "person" && this.#w.isOwner(spec.viewer.person);
		if (things.size > 0 && !owner) {
			throw invalid("args", "things: a view of things is an owner's (anyone else's things are a workspace's lists)");
		}
		const fields = [
			...conditionsOf(spec.where).flatMap((condition) =>
				condition.op === "since" || condition.op === "before" ? [condition.field] : [],
			),
			...spec.sort.flatMap((sort) => (sort.by === "summary" ? [`summary.${sort.field}`] : [])),
		];
		for (const field of fields.filter((each) => each.startsWith("summary."))) {
			const name = field.slice("summary.".length);
			// Every selected kind's summary in use declares it (a kind with none declares no field).
			for (const kind of [...lines, ...things]) {
				const fieldsOf: readonly string[] = this.#w.summaryOf(kind)?.fields ?? [];
				if (!fieldsOf.includes(name)) throw invalid("args", `things: ${kind}'s summary declares no field ${name}`);
			}
		}
		return { lineKinds: lines, thingKinds: things, marks };
	}

	/** The viewer state of `viewer`, made once while a view of it is open. */
	#viewer(viewer: ViewSpec["viewer"]): ViewerState {
		const key = viewer.kind === "person" ? `person/${viewer.person}` : `group/${viewer.group}`;
		let state = this.#viewers.get(key);
		if (state === undefined) {
			state = { key, viewer, owner: false, parties: [], marks: new Map() };
			this.#fill(state);
			this.#viewers.set(key, state);
		}
		return state;
	}

	/** Reads `state`'s owner flag and parties again, filed under each party. */
	#fill(state: ViewerState): void {
		for (const party of state.parties) removeFrom(this.#viewersOf, party, state);
		if (state.viewer.kind === "group") state.parties = [state.key];
		else {
			state.owner = this.#w.isOwner(state.viewer.person);
			state.parties = this.#w.partiesOf(state.viewer.person);
		}
		for (const party of state.parties) addTo(this.#viewersOf, party, state);
	}

	/** `state`'s marks of `name`, read into its own map once (index `mine`); kept by the flush from then on. */
	#readMarks(state: ViewerState, name: string): void {
		if (state.viewer.kind !== "person" || state.marks.has(name)) return;
		const rows = new Map<string, MarkValue>();
		for (const mark of this.c.marks.index("mine").get(state.viewer.person, name).values()) {
			rows.set(mark.row, markValue(mark));
		}
		state.marks.set(name, rows);
	}

	/**
	 * Takes what the commits since the last flush changed into the views and settles every touched view once (its
	 * observers told where it changed); views marked stale are built again after it.
	 */
	flush(): void {
		const b = this.#buffer;
		this.#buffer = emptyBuffer();
		if (this.#views.size === 0) return;
		// A view stale before this flush is built at its end, whatever its rebuild turn: commits chained on microtasks (no
		// event between them) postpone a rebuild to the next flush, never past it. Until then its touches are dropped.
		const due = this.#stale.size === 0 ? undefined : [...this.#stale];
		const touched = new Set<View>();
		const touch = (view: View, candidate: Candidate, swap = false) => {
			if (view.stale) return;
			view.touch(candidate, swap);
			touched.add(view);
		};
		const rebuild = (view: View) => {
			if (view.stale) return;
			view.stale = true;
			this.#stale.add(view);
		};
		const gone = new Map<string, WorkspaceLine>();
		for (const { before, after } of b.lines.values()) if (after === undefined) gone.set(before!.workspace, before!);
		const pathOf = (workspace: string) =>
			this.c.workspaces.get({ workspace })?.pathText ?? gone.get(workspace)?.pathText;
		this.#viewersChanged(b, rebuild);
		const renamed: string[] = [];
		this.#lines(b, touch, rebuild, renamed);
		for (const { before, after } of b.members.values())
			this.#at((after ?? before)!.workspace, (after ?? before)!.partyKey, touch, rebuild);
		for (const { before, after } of b.switches.values()) {
			const row = (after ?? before)!;
			// A thing's switch decides where it comes down, which no view's admission reads (a link's row is at its link).
			if (!row.itemKey.startsWith("thing/")) this.#at(row.workspace, row.itemKey, touch, rebuild);
		}
		const linkAt = (thing: string, at: string, kind: string) => {
			const path = pathOf(at);
			if (path === undefined) return;
			this.#ancestors(path, true, (view) => {
				if (view.selects("link", kind)) touch(view, { table: "link", thing, at });
			});
		};
		for (const { before, after } of b.links.values()) {
			const row = (after ?? before)!;
			linkAt(row.thing, row.workspace, row.of);
		}
		for (const { before, after } of b.things.values()) {
			if (before === undefined || after === undefined) continue;
			for (const link of this.c.links.index("byThing").get(after.thing).values())
				linkAt(after.thing, link.workspace, after.kind);
		}
		for (const workspace of renamed) {
			for (const link of this.c.links.index("here").get(workspace).values()) linkAt(link.thing, workspace, link.of);
		}
		for (const { before, after } of b.ticks.values()) {
			const row = (after ?? before)!;
			// A workspace's own ticks decide what one may do there, not what one sees.
			if (row.thing !== row.workspace) linkAt(row.thing, row.workspace, row.kind);
		}
		this.#marks(b, touch);
		const befores = beforesOf(b);
		for (const view of touched) if (!view.stale) tell(view, view.settle(befores), this.#context);
		for (const view of due ?? []) if (this.#stale.has(view)) this.#rebuild(view);
		if (this.#stale.size > 0) this.#drain();
	}

	/** `view` current: built now if it is stale (what a reader of its rows asks first). */
	current(view: View): View {
		if (view.stale) this.#rebuild(view);
		return view;
	}

	/** Builds stale `view` again; its observers look again from the start (what a row shows may change, order kept). */
	#rebuild(view: View): void {
		this.#stale.delete(view);
		if (!this.#views.has(view)) return;
		view.build();
		tell(view, 0, this.#context);
	}

	/** Builds the stale views again after the commit, one a turn of the event loop, so commits run between them. */
	#drain(): void {
		if (this.#draining) return;
		this.#draining = true;
		const next = () => {
			const [view] = this.#stale;
			if (view === undefined) {
				this.#draining = false;
				for (const resolve of this.#idle.splice(0)) resolve();
				return;
			}
			this.#rebuild(view);
			setImmediate(next);
		};
		setImmediate(next);
	}

	/** A viewer's groups or owner flag changed (or a group's): their parties read again, their views built again. */
	#viewersChanged(b: Buffer, rebuild: (view: View) => void): void {
		const keys = new Set<string>();
		for (const person of b.persons) keys.add(`person/${person}`);
		for (const { before, after } of b.groups.values()) {
			const group = `group/${(after ?? before)!.group}`;
			// A group's outside flag decides whether its members count as everyone: its members' views look again.
			for (const state of this.#viewersOf.get(group) ?? []) keys.add(state.key);
			keys.add(group);
		}
		for (const key of keys) {
			const state = this.#viewers.get(key);
			if (state === undefined) continue;
			this.#fill(state);
			for (const view of this.#byViewer.get(key) ?? []) rebuild(view);
		}
	}

	/**
	 * Lines: each changed one's row in the views that can hold it; a change of who is present at it; a renamed workspace
	 * holding no others into `renamed` (the things linked there are in a place of another name).
	 */
	#lines(
		b: Buffer,
		touch: (view: View, candidate: Candidate, swap?: boolean) => void,
		rebuild: (view: View) => void,
		renamed: string[],
	): void {
		for (const { before, after } of b.lines.values()) {
			const line = (after ?? before)!;
			if (before !== undefined && after !== undefined) {
				if (before.parent !== after.parent || before.pathText !== after.pathText) {
					this.#paths.clear();
					for (const view of this.#views) rebuild(view);
					return;
				}
				if (before.showsPeople !== after.showsPeople) this.#at(after.workspace, undefined, touch, rebuild);
				if (before.name !== after.name) {
					if (this.c.workspaces.index("children").get(after.workspace).size > 0) {
						// A container's names are every row's below it: the views ordering by places built again.
						this.#forgetPaths(after.pathText);
						for (const view of this.#placeReaders) rebuild(view);
					} else renamed.push(after.workspace);
				}
			} else {
				// Its names, and its parent's if it was the last below it (its names change with its role): read anew.
				this.#paths.delete(line.workspace);
				if (after === undefined && this.c.workspaces.index("children").get(line.parent).size === 0) {
					this.#paths.delete(line.parent);
				}
				// A container made or cut: who is present below it changed for everyone (a cut gives nothing below).
				if (this.c.workspaces.index("children").get(line.workspace).size > 0) {
					this.#at(line.workspace, undefined, touch, rebuild, line);
				}
			}
			// Nothing a view reads or shows changed (its view, its maker): the new record only takes the old one's slot.
			const swap = before !== undefined && after !== undefined && sameShown(before, after);
			this.#ancestors(line.pathText, false, (view) => {
				if (view.selects("line", line.kind)) touch(view, { table: "line", id: line.workspace }, swap);
			});
		}
	}

	/**
	 * A change at workspace `workspace` concerning `party` (`undefined`: every viewer): in the views of the viewers it
	 * concerns, what of them it can reach (`#overlap`). `line`: a line gone, as it was.
	 */
	#at(
		workspace: string,
		party: string | undefined,
		touch: (view: View, candidate: Candidate) => void,
		rebuild: (view: View) => void,
		line = this.c.workspaces.get({ workspace }),
	): void {
		if (line === undefined) return;
		// Everyone's and the agents' presence (and a line's own: `undefined`) concern every viewer; a party's, its own.
		const everyone = party === undefined || party === "everyone" || party === "agents";
		const viewers = everyone ? this.#viewers.values() : (this.#viewersOf.get(party) ?? []);
		for (const state of viewers) {
			for (const view of this.#byViewer.get(state.key) ?? []) this.#overlap(view, line, touch, rebuild);
		}
	}

	/**
	 * What of `view` a change of presence at `line` reaches: a view at or below it, or one over it when `line` holds
	 * workspaces, is built again after the commit; else (a leaf in its scope) the line and what it holds checked now.
	 */
	#overlap(
		view: View,
		line: WorkspaceLine,
		touch: (view: View, candidate: Candidate) => void,
		rebuild: (view: View) => void,
	): void {
		const scope = this.c.workspaces.get({ workspace: view.spec.under });
		if (scope === undefined) return;
		if (scope.pathText.startsWith(line.pathText)) {
			rebuild(view);
			return;
		}
		if (!line.pathText.startsWith(scope.pathText)) return;
		if (view.spec.depth === "here") {
			// Right in the scope: the line's own row is all a presence change at it reaches.
			if (line.parent === scope.workspace) touch(view, { table: "line", id: line.workspace });
			return;
		}
		if (this.c.workspaces.index("children").get(line.workspace).size > 0) {
			rebuild(view);
			return;
		}
		for (const candidate of view.candidatesAt(line)) touch(view, candidate);
	}

	/** Forgets the path names at and below the workspace with path text `pathText` (index `under`). */
	#forgetPaths(pathText: string): void {
		for (const line of this.c.workspaces.index("under").get(pathText).values()) this.#paths.delete(line.workspace);
	}

	/** Marks: its person's own map (when a view reads it), and the row in their views that read the mark. */
	#marks(b: Buffer, touch: (view: View, candidate: Candidate) => void): void {
		for (const { before, after } of b.marks.values()) {
			const row = (after ?? before)!;
			const state = this.#viewers.get(`person/${row.person}`);
			const rows = state?.marks.get(row.mark);
			if (rows !== undefined) {
				if (after === undefined) rows.delete(row.row);
				else rows.set(row.row, markValue(after));
			}
			for (const view of this.#byViewer.get(`person/${row.person}`) ?? []) {
				if (!view.readsMark(row.mark)) continue;
				const line = this.c.workspaces.get({ workspace: row.row });
				if (line !== undefined) {
					if (view.selects("line", line.kind)) touch(view, { table: "line", id: row.row });
					continue;
				}
				for (const link of this.c.links.index("byThing").get(row.row).values()) {
					touch(view, { table: "link", thing: row.row, at: link.workspace });
				}
			}
		}
	}

	/**
	 * Calls `visit` with every view whose scope can hold a row at `pathText`: a line (`self` false: its parent's `here`
	 * views and every ancestor's deep ones) or a link at that workspace (`self` true: its own `here` views, and the deep
	 * ones of it and every ancestor).
	 */
	#ancestors(pathText: string, self: boolean, visit: (view: View) => void): void {
		const ids = pathText.split("/");
		// The path text ends with `/`: its last part is empty.
		const last = ids.length - 2;
		const start = self ? last : last - 1;
		for (let at = start; at >= 0; at--) {
			const id = ids[at]!;
			if (at === start) for (const view of this.#here.get(id) ?? []) visit(view);
			for (const view of this.#deep.get(id) ?? []) visit(view);
		}
	}
}

/** Tells `view`'s observers the first place that changed (`undefined`: nothing); one that throws is reported. */
function tell(view: View, changed: number | undefined, context: Context): void {
	if (changed === undefined) return;
	for (const observer of [...view.observers]) {
		try {
			observer(changed);
		} catch (error) {
			reportError("things: a view's observer failed", error, context);
		}
	}
}

/** Whether a line's change leaves everything a view reads, shows or admits by as it was. */
function sameShown(before: WorkspaceLine, after: WorkspaceLine): boolean {
	return (
		before.name === after.name &&
		before.kind === after.kind &&
		before.touchedAt === after.touchedAt &&
		before.attention === after.attention &&
		before.madeAt === after.madeAt &&
		before.summary === after.summary &&
		before.summaryVersion === after.summaryVersion &&
		before.showsPeople === after.showsPeople &&
		before.parent === after.parent
	);
}

/** The rows and marks of buffer `b` as they were before its commits. */
function beforesOf(b: Buffer): Befores {
	const lines = new Map<string, WorkspaceLine | undefined>();
	for (const { before, after } of b.lines.values()) lines.set((before ?? after)!.workspace, before);
	const links = new Map<string, Map<string, LinkLine | undefined>>();
	for (const { before, after } of b.links.values()) {
		const row = (before ?? after)!;
		nested(links, row.thing).set(row.workspace, before);
	}
	const things = new Map<string, ThingLine | undefined>();
	for (const { before, after } of b.things.values()) things.set((before ?? after)!.thing, before);
	const marks = new Map<string, Map<string, Map<string, MarkValue | undefined>>>();
	for (const { before, after } of b.marks.values()) {
		const row = (before ?? after)!;
		nested(nested(marks, row.person), row.mark).set(row.row, before === undefined ? undefined : markValue(before));
	}
	return { lines, links, things, marks };
}

/**
 * A stored mark's value: a value of its mark's schema (a flag, a number or a text), which `MarkWrites.set` checked when
 * it was written; the column's own type is any JSON.
 */
function markValue(row: MarkLine): MarkValue {
	return row.value as MarkValue;
}

/** The map under `key` in `maps`, made when absent. */
function nested<V>(maps: Map<string, Map<string, V>>, key: string): Map<string, V> {
	let map = maps.get(key);
	if (map === undefined) {
		map = new Map();
		maps.set(key, map);
	}
	return map;
}

function emptyBuffer(): Buffer {
	return {
		lines: new Map(),
		things: new Map(),
		links: new Map(),
		members: new Map(),
		switches: new Map(),
		ticks: new Map(),
		marks: new Map(),
		persons: new Set(),
		groups: new Map(),
	};
}

function addTo<T>(sets: Map<string, Set<T>>, key: string, value: T): void {
	const set = sets.get(key) ?? new Set<T>();
	sets.set(key, set.add(value));
}

function removeFrom<T>(sets: Map<string, Set<T>>, key: string, value: T): void {
	const set = sets.get(key);
	if (set?.delete(value) && set.size === 0) sets.delete(key);
}
