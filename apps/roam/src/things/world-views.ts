// The World's open views (target §14, "Views"; kept current per commit as the World page proved it): each spec's view
// opened once and shared by every screen showing it, filed by scope (those right in a workspace, those under it) and by
// viewer, and kept current commit by commit. It classifies no commit: each changed row of each table maps to "re-check
// these rows in these views":
// - a workspace line: that row, in the views whose scope can hold it (found by walking its path's ancestors) and that
//   select its kind; a view reading no changed field only takes the new record in the old one's slot; a line's
//   `private` (and its removal, its cut) is also a change of who is present at it, below; a rename changes the
//   names places are ordered by: a container's, every row's below it (the views ordering by places over or under it
//   are built again), another's, the things living there (those rows checked again); a move changes every scope (rare:
//   built again); a cut forgets the names at and below it, and a leaf put back brings the things living there back;
// - a thing's place or the thing: its row, in the views covering the workspace it lives in (and lived in, moved);
// - a role row (or an elevation) at W, given, changed or taken: in the views of the viewers it concerns (by party key: a
//   person's, a group's members'), the rows at and under W checked again, lines and things, and no other; a view at or
//   below W is marked stale and built again at the end of the commit's `apply`; and W's own row in every children list
//   right above it, for every viewer: its own access counts the rows at W;
// - a role row on a thing: that thing's row in the views of the viewers it concerns covering its place (never an owner's:
//   their Admin passes it), and the child on the way to it in their children lists above; it makes nobody present at a
//   workspace, so no other row and no view whole;
// - a group membership, a group, a person: that viewer's parties read again, their views stale; a person's rows at
//   workspaces, in the children lists right above them (an owner flag given or taken changes those counts);
// - a mark: its person's own copy (what comparisons read), and that row in their views that read the mark;
// - a row's time window ended (no commit: the World's timer queue, `expiries.ts`): that row in its view, evaluated
//   again and settled at once.
//
// What a view of things costs its viewer: evaluating one reads the viewer's role at its place, as evaluating a session's
// line does (memoized at places holding others), and the thing's own role rows, one index read (none for an owner). A
// role changed at a place evaluates the lines and things of a view's scope under it, one changed on a thing that thing
// alone. A view ordering by places goes over its rows once (comparing, not evaluating them) where the viewer's presence
// at a place of some of them changed, or a leaf of theirs went: the name they stood by can't be read any more
// (`View.loseOrder`).
//
// The World hands each adopted commit to `apply`, inside the commit (`self.subscribeCommit`): it maps the commit's
// rows, settles each touched view once with the rows and marks as they were before (`Befores`: where a view finds
// them), tells their observers in the commit, and builds the views marked stale again at its end. A change of what a
// spec means (`redeclared`) builds every view again at once; a change of kinds' summaries only the views whose spec
// selects one of them (`redeclaredFor`).

import {
	type CachedChange,
	type Context,
	type EpochMs,
	invalid,
	type KindName,
	type OrderedValueObserver,
	type PartyKey,
	type PersonId,
	reportError,
	sessionOf,
	type TableItem,
	type ThingId,
	type ThingOrWorkspaceId,
	type WorkspaceId,
	type WorkspacePath,
} from "@earendil-works/pi-roam/v1";
import type { Caches, GroupLine, MarkLine, PartyRowLine, PlaceLine, ThingLine, WorkspaceLine } from "./caches.ts";
import { asThing, asWorkspace, partyKey, partyOf } from "./contract.ts";
import { Expiries, type Expiry, type WorldClock } from "./expiries.ts";
import { addTo, removeFrom } from "./keyed-sets.ts";
import type { ChildRow, RowAccess } from "./lists.ts";
import type { Mark, MarkValue } from "./marks.ts";
import { thingsPlugin } from "./plugin.ts";
import type { PathAsker, PathsHold } from "./presence-paths.ts";
import { type SelectionRow, sortRefusal, type ViewShape, type ViewSpec } from "./selection-spec.ts";
import type { SummaryReads } from "./summaries.ts";
import { NO_PARENT, pathOf } from "./tables.ts";
import {
	type Befores,
	type Candidate,
	candidateKey,
	conditionsOf,
	join,
	type Ref,
	type Resolved,
	View,
	type ViewerKey,
	type ViewerState,
	type ViewOp,
	type WorldReads,
} from "./world-view.ts";

/** The telemetry names this module counts under, the things layer's (target §2, "Names"). */
const WORLD_AGED = thingsPlugin.id("world-aged");

/** What the views read of the World besides `WorldReads`: the kinds a spec selects, the declared marks, summaries. */
export type ViewsWorld = Omit<
	WorldReads,
	"pathNames" | "knownNames" | "summaryIn" | "summaryOf" | "report" | "now" | "expire" | "dropExpiries" | "ownAccess"
> & {
	/** The World's clock: what time windows are measured against, and their timer. */
	readonly clock: WorldClock;
	/** The summaries in use, and rows' summaries read in their shape. */
	readonly summaries: SummaryReads;
	/** The workspace kinds and thing kinds `rows` selects now (every one, an interface's, or those named). */
	kindsOf(rows: ViewSpec["rows"]): { readonly lines: ReadonlySet<KindName>; readonly things: ReadonlySet<KindName> };
	/** Whether `rows` selects kind `kind` now, asked of `rows` alone (no walk of the kinds). */
	selects(rows: ViewSpec["rows"], kind: KindName): boolean;
	/** The declared marks now. */
	marks(): ReadonlyMap<string, TableItem<Mark>>;
	/** Whether person `person` is an owner now. */
	isOwner(person: PersonId): boolean;
	/** Holds the paths to presence of `viewer` (a person or an agent), for a children view (`presence-paths.ts`). */
	holdPaths(viewer: PathAsker): PathsHold;
	/** The party keys of person `person` now (their person, their groups). */
	partiesOf(person: PersonId): readonly PartyKey[];
	/** A viewer's first view opened: the World keeps its memoized roles while it holds one (`viewerReleased`). */
	viewerHeld(viewer: ViewSpec["viewer"]): void;
	/** A viewer's last view closed. */
	viewerReleased(viewer: ViewSpec["viewer"]): void;
};

/** One adopted commit's changes to the tables the views read (each a cache's `commit.changes`). */
export type ViewsCommit = {
	readonly lines: readonly CachedChange<WorkspaceLine>[];
	readonly things: readonly CachedChange<ThingLine>[];
	readonly places: readonly CachedChange<PlaceLine>[];
	readonly roles: readonly CachedChange<PartyRowLine>[];
	readonly marks: readonly CachedChange<MarkLine>[];
	readonly groups: readonly CachedChange<GroupLine>[];
	/** The persons whose row or group memberships changed. */
	readonly persons: ReadonlySet<PersonId>;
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
	/**
	 * The viewers that keep a place key of each container (`ViewerState.paths`; a leaf's is its parent's and its own
	 * part, not kept): what a rename, a cut or a move forgets, by key.
	 */
	readonly #memoized = new Map<string, Set<ViewerState>>();
	/** The views ordering by places (`group` or a text sort `where`): a container's rename builds them again. */
	readonly #placeReaders = new Set<View>();
	/** The views of registered Selections, each with its name and the spec it was opened with (`attach`). */
	readonly #named = new Map<View, Named>();
	/** The screens attached (`attach`): ended when the World closes. */
	readonly #holds = new Set<ViewHold>();
	/** The rows its views keep through a time window, due to be evaluated again as the window ends. */
	readonly #expiries: Expiries<View, Candidate>;

	/** The key its line reads take, reused (a cached table's `get` reads its key and keeps nothing). */
	readonly #lineKey: { workspace: WorkspaceId } = { workspace: NO_PARENT };

	constructor(c: Caches, world: ViewsWorld, context: Context) {
		this.c = c;
		this.#w = world;
		this.#context = context;
		this.#expiries = new Expiries(
			world.clock,
			(due) => this.#aged(due),
			(error) => reportError("things: rows aging out of their views failed", error, context),
		);
	}

	seesLine(state: ViewerState, line: WorkspaceLine): boolean {
		return this.#w.seesLine(state, line);
	}

	seesThing(state: ViewerState, row: ThingLine, workspace: WorkspaceId): boolean {
		return this.#w.seesThing(state, row, workspace);
	}

	summaryIn(kind: KindName) {
		return this.#w.summaries.of(kind);
	}

	summaryOf(row: WorkspaceLine | ThingLine) {
		return this.#w.summaries.summaryOf(row, this.#context);
	}

	isLeaf(kind: KindName): boolean {
		return this.#w.isLeaf(kind);
	}

	holdsWorkspaces(kind: KindName): boolean {
		return this.#w.holdsWorkspaces(kind);
	}

	ownAccess(state: ViewerState, line: WorkspaceLine): RowAccess {
		let count = 0;
		// The rows set right at the line (a place's few), never those above it.
		for (const row of this.c.roles.index("here").get(line.workspace).values()) {
			if (row.role === "none" || row.partyKey === state.key) continue;
			if (row.party.kind === "group" || (row.party.kind === "person" && !this.#w.isOwner(row.party.person))) count++;
		}
		// Its agents' elevations, if it is a session (index `byParty`: a few).
		const elevated = this.c.elevations
			.index("byParty")
			.get(partyKey({ kind: "agent", session: sessionOf(line.workspace) })).size;
		return { private: line.private, count, elevated };
	}

	now(): EpochMs {
		return this.#w.clock.now();
	}

	expire(view: View, candidate: Candidate, at: EpochMs | undefined): void {
		this.#expiries.set(view, candidateKey(candidate), candidate, at);
	}

	dropExpiries(view: View): void {
		this.#expiries.dropOwner(view);
	}

	/**
	 * Rows whose time window ended (`expiries.ts`; a closed view's entries went with it): each touched in its view to be
	 * evaluated again, and each such view settled once (nothing changed in the caches: each row is found where it is),
	 * its observers told.
	 */
	#aged(due: readonly Expiry<View, Candidate>[]): void {
		const touched = new Set<View>();
		for (const { owner: view, value: candidate } of due) {
			view.touch(candidate, false);
			touched.add(view);
		}
		this.#context.telemetry.metrics?.counter(WORLD_AGED).add(due.length);
		for (const view of touched) view.settle(NO_CHANGES);
	}

	/**
	 * The place key of `workspace` for `state` (`WorldReads.pathNames`): each workspace's folded name where the viewer is
	 * present, else its id; memoized in the viewer's state for workspaces holding others.
	 */
	pathNames(state: ViewerState, workspace: WorkspaceId): string {
		const known = state.paths.get(workspace);
		if (known !== undefined) return known;
		this.#lineKey.workspace = workspace;
		const line = this.c.workspaces.get(this.#lineKey);
		if (line === undefined) return "";
		// A root's names are none (the names start below it).
		const part = this.#w.seesLine(state, line) ? line.sort : line.workspace;
		const names = line.parent === NO_PARENT ? "" : join(this.pathNames(state, line.parent), part);
		if (this.c.workspaces.index("children").get(workspace).size > 0) {
			state.paths.set(workspace, names);
			addTo(this.#memoized, workspace, state);
		}
		return names;
	}

	knownNames(state: ViewerState, workspace: WorkspaceId): string | undefined {
		return state.paths.get(workspace);
	}

	report(error: unknown): void {
		reportError("things: a view's observer failed", error, this.#context);
	}

	/** Forgets every viewer's place key of `workspace`. */
	#forget(workspace: WorkspaceId): void {
		for (const state of this.#memoized.get(workspace) ?? []) state.paths.delete(workspace);
		this.#memoized.delete(workspace);
	}

	/** Forgets `state`'s place keys of the workspaces at and below path text `pathText` (`EVERY_PATH`: every one). */
	#forgetFor(state: ViewerState, pathText: WorkspacePath): void {
		for (const workspace of [...state.paths.keys()]) {
			const line = this.c.workspaces.get({ workspace });
			if (line !== undefined && !line.pathText.startsWith(pathText)) continue;
			state.paths.delete(workspace);
			removeFrom(this.#memoized, workspace, state);
		}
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
		this.#expiries.batch(() => view.build());
		this.#views.add(view);
		this.#byId.set(id, view);
		this.#file(view);
		return view;
	}

	/** Closes `view` (its last screen went): its viewer goes with its last view. */
	close(view: View): void {
		if (!this.#views.delete(view)) return;
		this.#expiries.dropOwner(view);
		view.paths?.release();
		this.#byId.delete(view.id);
		this.#named.delete(view);
		this.#unfile(view);
		const state = view.state;
		const left = this.#byViewer.get(state.key);
		if (left === undefined) {
			this.#viewers.delete(state.key);
			for (const party of state.parties) removeFrom(this.#viewersOf, party, state);
			this.#forgetFor(state, EVERY_PATH);
			this.#w.viewerReleased(state.viewer);
		} else this.#keepMarksRead(state);
	}

	/**
	 * Closes every view (the World closed with its store attempt): every screen attached ends `failed` with `error`
	 * (its source attaches again to the next World).
	 */
	closeAll(error: unknown): void {
		const holds = [...this.#holds];
		this.#holds.clear();
		for (const view of [...this.#views]) this.close(view);
		this.#expiries.close();
		for (const hold of holds) hold.observer.end({ kind: "failed", error });
	}

	/**
	 * Attaches one screen's `observer` to the view of registered Selection `name` (its spec now `registered`,
	 * `undefined`: no plugin registers it) as `frame` sees it: the open view of the same key, else one opened now. A
	 * spec that does not resolve (no registration; a mark nobody declares, a summary field a kind lacks) holds nothing,
	 * reported. The key is built once.
	 */
	attach(
		name: string,
		registered: ViewShape | undefined,
		frame: ViewFrame,
		observer: OrderedValueObserver<Ref>,
		context: Context,
	): ViewHold {
		return this.#hold({ name, registered, built: false }, frame, observer, context);
	}

	/**
	 * Attaches one screen's `observer` to the view the things layer builds itself as `name` with `shape` (a children
	 * list's), as `frame` sees it: `attach`'s, but no registration changes it (`reregistered` leaves it), and it shows the
	 * workspaces toward its viewer's presence too (inert).
	 */
	attachBuilt(
		name: string,
		shape: ViewShape,
		frame: ViewFrame,
		observer: OrderedValueObserver<Ref>,
		context: Context,
	): ViewHold {
		return this.#hold({ name, registered: shape, built: true }, frame, observer, context);
	}

	#hold(named: Named, frame: ViewFrame, observer: OrderedValueObserver<Ref>, context: Context): ViewHold {
		const hold = new ViewHold(this, observer, this.#viewOf(named, frame), context);
		hold.view.observers.add(hold.told);
		this.#holds.add(hold);
		return hold;
	}

	/** Lets go of `hold` (its screen's source detached): its view closed with its last screen. */
	detach(hold: ViewHold): void {
		if (!this.#holds.delete(hold)) return;
		hold.view.observers.delete(hold.told);
		if (hold.view.observers.size === 0) this.close(hold.view);
	}

	/**
	 * The registrations changed (`registeredOf`: each name's spec now, `undefined`: none): each view of a name whose
	 * spec is another resolved and built again with it (its viewer and workspace kept, the marks it reads
	 * copied and those its viewer's views no longer read dropped), its screens told its rows whole; one no longer
	 * registered holds nothing, reported.
	 */
	reregistered(registeredOf: (name: string) => ViewShape | undefined): void {
		const viewers = new Set<ViewerState>();
		for (const [view, named] of [...this.#named]) {
			if (named.built) continue;
			const registered = registeredOf(named.name);
			if (registered === named.registered) continue;
			named.registered = registered;
			this.#unfile(view);
			const frame = { viewer: view.spec.viewer, under: view.spec.under };
			const spec = specOf(registered, frame);
			view.respec(spec, this.#resolveNamed(named.name, registered, spec));
			// The marks the new spec reads, copied before it builds (as an opening does); those no view reads, dropped.
			for (const mark of view.resolved.marks.keys()) this.#readMarks(view.state, mark);
			viewers.add(view.state);
			this.#file(view);
			this.#rebuild(view);
		}
		for (const state of viewers) this.#keepMarksRead(state);
	}

	/** The open view of `name` seen as `frame`, else one opened (see `attach`). */
	#viewOf(named: Named, frame: ViewFrame): View {
		const { name, registered } = named;
		const key = viewKey(name, frame);
		const open = this.#byId.get(key);
		if (open !== undefined) return open;
		const spec = specOf(registered, frame);
		const resolved = this.#resolveNamed(name, registered, spec);
		const state = this.#viewer(spec.viewer);
		// A children list (the one view built here) shows the workspaces toward its viewer's presence too (inert): it reads
		// their paths.
		const paths = named.built ? this.#pathsOf(spec.viewer) : undefined;
		const view = new View(key, spec, resolved ?? UNRESOLVED, state, this, paths);
		view.redeclare(resolved);
		for (const mark of view.resolved.marks.keys()) this.#readMarks(state, mark);
		this.#expiries.batch(() => view.build());
		this.#views.add(view);
		this.#byId.set(key, view);
		this.#file(view);
		this.#named.set(view, { ...named });
		return view;
	}

	/** The paths to presence a children view of `viewer` reads: a person's or an agent's, none for anyone else. */
	#pathsOf(viewer: ViewSpec["viewer"]): PathsHold | undefined {
		switch (viewer.kind) {
			case "person":
			case "agent":
				return this.#w.holdPaths(viewer);
			default:
				return undefined;
		}
	}

	/** `spec` (Selection `name`'s, registered as `registered`) resolved, or `undefined` (reported): it holds nothing. */
	#resolveNamed(name: string, registered: ViewShape | undefined, spec: ViewSpec): Resolved | undefined {
		if (registered === undefined) {
			reportError(`things: no plugin registers the Selection ${name}; it holds nothing`, undefined, this.#context);
			return undefined;
		}
		try {
			return this.#resolve(spec);
		} catch (error) {
			reportError(`things: the Selection ${name} does not resolve; it holds nothing`, error, this.#context);
			return undefined;
		}
	}

	/** Files `view` by its scope and viewer (and as a reader of places). */
	#file(view: View): void {
		addTo(view.spec.depth === "here" ? this.#here : this.#deep, view.spec.under, view);
		addTo(this.#byViewer, view.state.key, view);
		if (view.reads.has("where")) this.#placeReaders.add(view);
	}

	/** Takes `view` out of the files `#file` put it in. */
	#unfile(view: View): void {
		this.#placeReaders.delete(view);
		removeFrom(view.spec.depth === "here" ? this.#here : this.#deep, view.spec.under, view);
		removeFrom(this.#byViewer, view.state.key, view);
	}

	/**
	 * What a spec means changed (kinds, workspace kinds, interfaces' owners, declared marks): every view resolved again
	 * (one a spec no longer resolves holds nothing, reported) and built again now, its observers told.
	 */
	redeclared(): void {
		this.#redeclare(this.#views);
	}

	/**
	 * Kinds `kinds`' summaries in use changed: the views whose spec selects any of them resolved and built again
	 * (`redeclared`). By what the spec selects, not what the view resolved to: one that no longer resolved (a summary
	 * field gone) selects nothing, and the change restoring the field is its to hear.
	 */
	redeclaredFor(kinds: readonly KindName[]): void {
		if (kinds.length === 0) return;
		const reading = [...this.#views].filter((view) => kinds.some((kind) => this.#w.selects(view.spec.rows, kind)));
		this.#redeclare(reading);
	}

	/** `views` resolved and built again; each viewer's mark copies kept only for the marks its views still read. */
	#redeclare(views: Iterable<View>): void {
		const viewers = new Set<ViewerState>();
		for (const view of views) {
			let resolved: Resolved | undefined;
			try {
				resolved = this.#resolve(view.spec);
			} catch (error) {
				reportError(`things: view ${view.id} no longer resolves; it holds nothing`, error, this.#context);
			}
			view.redeclare(resolved);
			for (const name of view.resolved.marks.keys()) this.#readMarks(view.state, name);
			viewers.add(view.state);
			this.#rebuild(view);
		}
		for (const state of viewers) this.#keepMarksRead(state);
	}

	/** Drops `state`'s copies of the marks none of its open views reads. */
	#keepMarksRead(state: ViewerState): void {
		const views = [...(this.#byViewer.get(state.key) ?? [])];
		for (const name of [...state.marks.keys()]) {
			if (!views.some((view) => view.readsMark(name))) state.marks.delete(name);
		}
	}

	/**
	 * How many views are open, and the viewers, their parties' files, marks and path names kept for them, and the rows
	 * queued to age out of their time windows.
	 */
	held(): {
		readonly views: number;
		readonly viewers: number;
		readonly parties: number;
		readonly marks: number;
		readonly paths: number;
		readonly expiring: number;
	} {
		let marks = 0;
		for (const state of this.#viewers.values()) for (const rows of state.marks.values()) marks += rows.size;
		let paths = 0;
		for (const state of this.#viewers.values()) paths += state.paths.size;
		return {
			views: this.#views.size,
			viewers: this.#viewers.size,
			parties: this.#viewersOf.size,
			marks,
			paths,
			expiring: this.#expiries.size,
		};
	}

	/** Every spec rule the types can't state, checked at open: the marks it names exist, its sort keys fit, its kinds. */
	#resolve(spec: ViewSpec): Resolved {
		const declared = this.#w.marks();
		// Its rows carry every mark the viewer has on them: it reads every declared mark.
		const marks = new Map<string, Mark>();
		for (const [name, { value }] of declared) marks.set(name, value);
		const need = (name: string) => {
			if (!marks.has(name)) throw invalid("args", `things: no mark ${name}`);
		};
		for (const condition of conditionsOf(spec.where))
			if (condition.op === "mine" || condition.op === "before") need(condition.mark);
		for (const sort of spec.sort) if (sort.by === "mark") need(sort.mark);
		const sorted = sortRefusal(spec.sort);
		if (sorted !== undefined) throw invalid("args", `things: ${sorted}`);
		const { lines, things } = this.#w.kindsOf(spec.rows);
		const fields = [
			...conditionsOf(spec.where).flatMap((condition) =>
				condition.op === "within" || condition.op === "before" ? [condition.field] : [],
			),
			...spec.sort.flatMap((sort) => (sort.by === "summary" ? [`summary.${sort.field}`] : [])),
		];
		for (const field of fields.filter((each) => each.startsWith("summary."))) {
			const name = field.slice("summary.".length);
			// Every selected kind's summary in use declares it (a kind with none declares no field).
			for (const kind of [...lines, ...things]) {
				const fieldsOf: readonly string[] = this.#w.summaries.of(kind)?.fields ?? [];
				if (!fieldsOf.includes(name)) throw invalid("args", `things: ${kind}'s summary declares no field ${name}`);
			}
		}
		const texts = new Set<string>();
		for (const sort of spec.sort) {
			if (sort.by !== "summary") continue;
			if (!this.#textField(sort.field, [...lines, ...things])) continue;
			// A text sorts ascending, as names do (a row's order fields are compared ascending).
			if (sort.dir === "desc")
				throw invalid("args", `things: summary field ${sort.field} is a text: it sorts ascending`);
			texts.add(sort.field);
		}
		return { lineKinds: spec.rows.kind === "lines" ? "every" : lines, thingKinds: things, marks, texts };
	}

	/**
	 * Whether summary field `field` holds texts in every one of `kinds` (their summaries in use: a field is declared a
	 * number or a text, `SummaryField`, in any form its schema allows: `str()`, a `lit` or `oneOf` of texts), or numbers;
	 * a field holding both, in one kind or across them, sorts no list.
	 */
	#textField(field: string, kinds: readonly KindName[]): boolean {
		const types = new Set<FieldType>();
		for (const kind of kinds) {
			// A summary's schema is an object (`defineSummary`), a JSON Schema whose properties carry their types.
			const schema = this.#w.summaries.of(kind)?.schema as
				| { readonly properties?: Readonly<Record<string, FieldSchema>> }
				| undefined;
			const property = schema?.properties?.[field];
			if (property !== undefined) for (const type of typesOf(property)) types.add(type);
		}
		if (types.size > 1) throw invalid("args", `things: summary field ${field} holds texts and numbers`);
		return types.has("text");
	}

	/** The viewer state of `viewer`, made once while a view of it is open. */
	#viewer(viewer: ViewSpec["viewer"]): ViewerState {
		const key = viewerKey(viewer);
		let state = this.#viewers.get(key);
		if (state === undefined) {
			state = { key, viewer, owner: false, parties: [], marks: new Map(), paths: new Map() };
			this.#w.viewerHeld(viewer);
			this.#fill(state);
			this.#viewers.set(key, state);
		}
		return state;
	}

	/** Reads `state`'s owner flag and parties again, filed under each party. */
	#fill(state: ViewerState): void {
		for (const party of state.parties) removeFrom(this.#viewersOf, party, state);
		const { viewer } = state;
		switch (viewer.kind) {
			case "person":
				state.owner = this.#w.isOwner(viewer.person);
				state.parties = this.#w.partiesOf(viewer.person);
				break;
			case "group":
			case "agent":
				// A group or an agent viewer is its own party.
				state.parties = [state.key as PartyKey];
				break;
			case "server":
				state.owner = true;
				break;
		}
		for (const party of state.parties) addTo(this.#viewersOf, party, state);
	}

	/**
	 * `state`'s marks of `name`, read into its own map once (index `mine`); kept by each commit's `apply` from then on.
	 */
	#readMarks(state: ViewerState, name: string): void {
		if (state.viewer.kind !== "person" || state.marks.has(name)) return;
		const rows = new Map<ThingOrWorkspaceId, MarkValue>();
		for (const mark of this.c.marks.index("mine").get(state.viewer.person, name).values()) {
			rows.set(mark.row, markValue(mark));
		}
		state.marks.set(name, rows);
	}

	/**
	 * Takes what adopted commit `b` changed into the views and settles every touched view once (its observers told
	 * where it changed, in the commit); the views a change reaches whole (marked stale) are built again at its end.
	 */
	apply(b: ViewsCommit): void {
		if (this.#views.size === 0) return;
		const touched = new Set<View>();
		const stale = new Set<View>();
		// A view a change reaches whole is built again at the end; its touches meanwhile are dropped.
		const touch = (view: View, candidate: Candidate, swap = false) => {
			if (stale.has(view)) return;
			view.touch(candidate, swap);
			touched.add(view);
		};
		const rebuild = (view: View) => void stale.add(view);
		const gone = new Map<string, WorkspaceLine>();
		for (const { before, after } of b.lines.values()) if (after === undefined) gone.set(before!.workspace, before!);
		const pathOf = (workspace: WorkspaceId) =>
			this.c.workspaces.get({ workspace })?.pathText ?? gone.get(workspace)?.pathText;
		const thingAt = (thing: ThingId, at: WorkspaceId, kind: KindName) => {
			const path = pathOf(at);
			if (path === undefined) return;
			this.#thingAt(thing, path, kind, (view, candidate) => {
				touch(view, candidate);
				// Nobody is present in a workspace gone: the name its things were ordered by can't be read any more.
				if (gone.has(at) && this.#placeReaders.has(view)) view.loseOrder();
			});
		};
		this.#viewersChanged(b, rebuild);
		const placedAgain: WorkspaceId[] = [];
		this.#lines(b, touch, rebuild, placedAgain);
		// The lines a line gone in this commit was right below: containers whose lines below went with them.
		const goneParents = new Set<string>();
		for (const line of gone.values()) goneParents.add(line.parent);
		for (const line of gone.values()) this.#cut(line, goneParents.has(line.workspace), touch, rebuild, thingAt);
		const befores = beforesOf(b);
		for (const { before, after } of b.roles.values()) {
			const row = (after ?? before)!;
			// A row at a workspace decides its party's presence there and below; a row on a thing what they see of that
			// thing, and their path to its place.
			const line = this.c.workspaces.get({ workspace: asWorkspace(row.at) });
			if (line !== undefined) {
				this.#at(line.workspace, row.partyKey, touch, rebuild);
				this.#ownAccessOf(line, touch);
			} else {
				// Its place now, or before this commit: a row on a thing removed in it.
				const thing = asThing(row.at);
				const place = this.c.places.get({ thing }) ?? befores.places.get(thing);
				if (place !== undefined) this.#onThing(place, row.partyKey, touch);
			}
			// An agents' row, an elevation perhaps: their session's row counts its elevations (`ownAccess`).
			const party = partyOf(row.partyKey);
			if (party.kind !== "agent") continue;
			const session = this.c.workspaces.get({ workspace: party.session });
			if (session !== undefined) this.#ownAccessOf(session, touch);
		}
		for (const person of b.persons) {
			for (const row of this.c.roles
				.index("byParty")
				.get(partyKey({ kind: "person", person }))
				.values()) {
				const line = this.c.workspaces.get({ workspace: asWorkspace(row.at) });
				if (line !== undefined) this.#ownAccessOf(line, touch);
			}
		}
		// A thing placed, gone or moved: its row in the views covering where it lived and where it lives; moved, the
		// paths of the parties with a row on it lead to its new place.
		for (const { before, after } of b.places.values()) {
			if (before !== undefined) thingAt(before.thing, before.workspace, before.kind);
			if (after === undefined || after.workspace === before?.workspace) continue;
			thingAt(after.thing, after.workspace, after.kind);
			if (before === undefined) continue;
			for (const { partyKey } of this.c.roles.index("here").get(after.thing).values()) {
				this.#onThing(before, partyKey, touch);
				this.#onThing(after, partyKey, touch);
			}
		}
		for (const { before, after } of b.things.values()) {
			if (before === undefined || after === undefined) continue;
			const place = this.c.places.get({ thing: after.thing });
			if (place !== undefined) thingAt(after.thing, place.workspace, after.kind);
		}
		for (const workspace of placedAgain) {
			for (const { thing, kind } of this.c.places.index("here").get(workspace).values())
				thingAt(thing, workspace, kind);
		}
		this.#marks(b, touch);
		// The commit's time-window entries set together: the timer reconciled once.
		this.#expiries.batch(() => {
			for (const view of touched) if (!stale.has(view)) view.settle(befores);
			for (const view of stale) this.#rebuild(view);
		});
	}

	/**
	 * Things judged again with no row of theirs changed (a device policy install, `World.policyChanged`): each touched in
	 * the views at and above its place selecting its kind, by key, and those views settled once.
	 */
	judged(things: ReadonlySet<ThingId>): void {
		if (this.#views.size === 0) return;
		const touched = new Set<View>();
		const touch = (view: View, candidate: Candidate) => {
			view.touch(candidate, false);
			touched.add(view);
		};
		for (const thing of things) {
			const row = this.c.things.get({ thing });
			const place = this.c.places.get({ thing });
			const path = place === undefined ? undefined : this.c.workspaces.get({ workspace: place.workspace })?.pathText;
			if (row !== undefined && path !== undefined) this.#thingAt(thing, path, row.kind, touch);
		}
		this.#expiries.batch(() => {
			for (const view of touched) view.settle(NO_CHANGES);
		});
	}

	/** Touches thing `thing` of kind `kind`, living at path `path`, in the views at and above it selecting its kind. */
	#thingAt(
		thing: ThingId,
		path: WorkspacePath,
		kind: KindName,
		touch: (view: View, candidate: Candidate) => void,
	): void {
		this.#ancestors(path, true, (view) => {
			if (view.selects("thing", kind)) touch(view, { table: "thing", thing });
		});
	}

	/**
	 * Builds `view` again; its observers take its rows whole (what a row shows may change, order kept); its
	 * time-window entries set as one batch.
	 */
	#rebuild(view: View): void {
		if (this.#views.has(view)) this.#expiries.batch(() => view.build());
	}

	/**
	 * A line gone (a cut: its lines below stay cached until the removal's clear sweeps them): every view scoped at it
	 * or below is built again, and the lines below and the things at it and below leave every view above, in this
	 * commit. Its place keys are forgotten as a change of who is present at it (`#lines`: a container gone reaches every
	 * viewer at and below it; a leaf's key is kept by nobody). The walk is the subtree's lines and places: what leaves the
	 * views. A container gone with lines right below it in the same commit (`goneBelow`: an archive takes the subtree
	 * at once) leaves no names to find those rows by place: the views above ordering by places are built again (as a
	 * move's are).
	 */
	#cut(
		line: WorkspaceLine,
		goneBelow: boolean,
		touch: (view: View, candidate: Candidate) => void,
		rebuild: (view: View) => void,
		thingAt: (thing: ThingId, at: WorkspaceId, kind: KindName) => void,
	): void {
		const below = [...this.c.workspaces.index("under").get(line.pathText).values()];
		if (goneBelow) {
			this.#ancestors(line.pathText, false, (view) => {
				if (this.#placeReaders.has(view)) rebuild(view);
			});
		}
		for (const at of [line, ...below]) {
			for (const view of this.#here.get(at.workspace) ?? []) rebuild(view);
			for (const view of this.#deep.get(at.workspace) ?? []) rebuild(view);
			if (at !== line) {
				this.#ancestors(at.pathText, false, (view) => {
					if (view.selects("line", at.kind)) touch(view, { table: "line", workspace: at.workspace });
				});
			}
			for (const { thing, kind } of this.c.places.index("here").get(at.workspace).values())
				thingAt(thing, at.workspace, kind);
		}
	}

	/**
	 * A container renamed: its name is in the place key of every row below it, so the views ordering by places that can
	 * hold such a row are built again, those scoped at it or above it (`#ancestors`, with its own `here` views) and those
	 * scoped below it, as `#moved` and `#cut` scope theirs; a view in a subtree beside it holds no row whose key names it.
	 * Its place keys and those below it are read anew. O(depth + subtree), the views found by scope.
	 */
	#renamed(line: WorkspaceLine, rebuild: (view: View) => void): void {
		this.#forgetPaths(line.pathText);
		const reached = new Set<View>();
		this.#ancestors(line.pathText, true, (view) => reached.add(view));
		this.#scopedAtOrBelow(line.pathText, (view) => reached.add(view));
		for (const view of reached) if (this.#placeReaders.has(view)) rebuild(view);
	}

	/**
	 * A viewer's groups or owner flag changed (or a group was made or gone): their parties read again, their views
	 * built again.
	 */
	#viewersChanged(b: ViewsCommit, rebuild: (view: View) => void): void {
		const keys = new Set<string>();
		for (const person of b.persons) keys.add(`person/${person}`);
		for (const { before, after } of b.groups.values()) {
			// A renamed group (its manager never changes) decides nobody's view, and no view shows its name.
			if (before !== undefined && after !== undefined) continue;
			const group = `group/${(after ?? before)!.group}`;
			// A group made or gone: its members' views look again.
			for (const state of this.#viewersOf.get(group) ?? []) keys.add(state.key);
			keys.add(group);
		}
		for (const key of keys) {
			const state = this.#viewers.get(key);
			if (state === undefined) continue;
			this.#fill(state);
			// Where it is present may have changed anywhere: its place keys read anew.
			this.#forgetFor(state, EVERY_PATH);
			for (const view of this.#byViewer.get(key) ?? []) rebuild(view);
		}
	}

	/**
	 * Lines: each changed one's row in the views that can hold it; a change of who is present at it; a renamed
	 * workspace holding no others, and a leaf put back, into `placedAgain` (the things living there are in a place of
	 * another name, or back in the views).
	 */
	#lines(
		b: ViewsCommit,
		touch: (view: View, candidate: Candidate, swap?: boolean) => void,
		rebuild: (view: View) => void,
		placedAgain: WorkspaceId[],
	): void {
		for (const { before, after } of b.lines.values()) {
			const line = (after ?? before)!;
			if (before !== undefined && after !== undefined) {
				// A moved workspace (a new parent): what its move reaches, once for its subtree. A line below it whose
				// path text changed with it is part of that walk.
				if (before.parent !== after.parent) {
					this.#moved(before, after, touch, rebuild);
					continue;
				}
				if (before.pathText !== after.pathText) continue;
				if (before.private !== after.private) this.#at(after.workspace, undefined, touch, rebuild);
				if (before.name !== after.name) {
					if (this.c.workspaces.index("children").get(after.workspace).size > 0) this.#renamed(after, rebuild);
					else placedAgain.push(after.workspace);
				}
			} else {
				// Its names, and its parent's if it was the last below it (its names change with its role): read anew
				// (those below a cut line are forgotten by the cut's walk, `#cut`).
				this.#forget(line.workspace);
				if (after === undefined && this.c.workspaces.index("children").get(line.parent).size === 0) {
					this.#forget(line.parent);
				}
				// A container made or cut: who is present below it changed for everyone (a cut gives nothing below).
				if (this.c.workspaces.index("children").get(line.workspace).size > 0) {
					this.#at(line.workspace, undefined, touch, rebuild, line);
				} else if (after !== undefined) {
					// A leaf put back (its line cut in an earlier commit of the group, its places still cached): the
					// things living there are in the views above again.
					placedAgain.push(after.workspace);
				}
			}
			// Nothing a view reads or shows changed (its view, its maker): the new record only takes the old one's
			// slot.
			const swap = before !== undefined && after !== undefined && sameShown(before, after);
			this.#ancestors(line.pathText, false, (view) => {
				if (view.selects("line", line.kind)) touch(view, { table: "line", workspace: line.workspace }, swap);
			});
		}
	}

	/**
	 * A workspace moved from `before`'s place to `after`'s (target §8, "Moving a workspace"): every viewer's place keys
	 * at and below it forgotten (its names and who is present there may differ); the views scoped at or below it built
	 * again; the views scoped above its old or its new place reached by what the move changes for them: a `here` view
	 * the child of its scope on each of the two paths (the moved one right below its old and new parent; above them,
	 * whether that child still leads toward a children view's viewer), a deep view its subtree's lines and things as
	 * candidates, or built again when it orders by places (`where`); every other view untouched. O(depth + subtree),
	 * the views found by scope.
	 */
	#moved(
		before: WorkspaceLine,
		after: WorkspaceLine,
		touch: (view: View, candidate: Candidate) => void,
		rebuild: (view: View) => void,
	): void {
		this.#forgetPaths(after.pathText);
		// Its old parent may have lost its last child and its new one gained a first: their names change with their
		// role (a container's, a leaf's), as a removal's and a make's do.
		this.#forget(before.parent);
		this.#forget(after.parent);
		this.#scopedAtOrBelow(after.pathText, rebuild);
		// A view scoped above takes the child of its scope on each path (a `here` view); a deep one, once whichever paths
		// pass its scope (their shared ancestors), the moved subtree's candidates it selects (`candidatesAt`: its kinds,
		// no thing for a view of no thing kind), or is built again when it orders by places.
		const deep = new Set<View>();
		for (const path of [before.pathText, after.pathText]) {
			const ids = pathOf(path).slice(0, -1);
			ids.forEach((id, i) => {
				const child = i + 1 < ids.length ? ids[i + 1]! : after.workspace;
				for (const view of this.#here.get(id) ?? []) touch(view, { table: "line", workspace: child });
				for (const view of this.#deep.get(id) ?? []) deep.add(view);
			});
		}
		for (const view of deep) {
			if (this.#placeReaders.has(view)) rebuild(view);
			else for (const candidate of view.candidatesAt(after)) touch(view, candidate);
		}
	}

	/**
	 * A change at workspace `workspace` concerning `partyKey` (`undefined`: every viewer): in the views of the viewers it
	 * concerns, what of them it can reach (`#overlap`). `line`: a line gone, as it was.
	 */
	#at(
		workspace: WorkspaceId,
		partyKey: PartyKey | undefined,
		touch: (view: View, candidate: Candidate) => void,
		rebuild: (view: View) => void,
		line = this.c.workspaces.get({ workspace }),
	): void {
		if (line === undefined) return;
		// A line's own change (`undefined`) concerns every viewer; a party's row, its own.
		const viewers = partyKey === undefined ? this.#viewers.values() : (this.#viewersOf.get(partyKey) ?? []);
		for (const state of viewers) {
			// A role row (`partyKey` given) decides its party's presence: an owner's too (an owner is present by their
			// rows, the Pi row the owner flag writes among them). A line made, cut or put back (`undefined`) also decides
			// which lines below exist for every viewer.
			// Whether it is present at and below `line` may have changed: its place keys there read anew (the rows ordered
			// by them placed again, `#overlap`).
			this.#forgetFor(state, line.pathText);
			for (const view of this.#byViewer.get(state.key) ?? []) this.#overlap(view, line, touch, rebuild);
		}
	}

	/**
	 * What of `view` a change of presence at `line` reaches: a view at or below it is built again after the commit; one
	 * over it checks the line and, for a deep one, what is under it (`View.candidatesAt`), and no other row.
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
			// Right in the scope: the line's own row is all a presence change at it reaches. Deeper, in a children
			// view, the scope's child on its path: whether that child leads toward the viewer's presence may change.
			if (line.parent === scope.workspace) touch(view, { table: "line", workspace: line.workspace });
			else if (view.paths !== undefined) touch(view, { table: "line", workspace: childOnPath(line, scope) });
			return;
		}
		const byPlaces = this.#placeReaders.has(view);
		const holds = this.c.workspaces.index("children").get(line.workspace).size > 0;
		// A container cut: the lines below it stay cached under names nobody reads any more.
		if (byPlaces && holds && this.c.workspaces.get({ workspace: line.workspace }) === undefined) {
			rebuild(view);
			return;
		}
		for (const candidate of view.candidatesAt(line)) {
			touch(view, candidate);
			// The line's name is in the place key of what is below it only while the viewer is present there: before,
			// unknown now. An owner and the server are present before and after.
			if (byPlaces && !view.state.owner && (holds || candidate.table === "thing")) view.loseOrder();
		}
	}

	/**
	 * A row of party `partyKey` on the thing at `place` (where it lives, or lived before this commit) given, changed or
	 * taken, or that thing moved: in the views of the viewers it concerns whose scope holds the place, the thing's row
	 * where they select its kind, and in a children list the scope's child on the way there (whether it still leads toward
	 * the thing, inert). An owner's Admin passes it: nothing in theirs. Nobody's presence changed, so no line's row and no
	 * place key.
	 */
	#onThing(place: PlaceLine, partyKey: PartyKey, touch: (view: View, candidate: Candidate) => void): void {
		const line = this.c.workspaces.get({ workspace: place.workspace });
		// Its place gone in this commit: the line's own change takes it out.
		if (line === undefined) return;
		for (const state of this.#viewersOf.get(partyKey) ?? []) {
			if (state.owner) continue;
			for (const view of this.#byViewer.get(state.key) ?? []) {
				const scope = this.c.workspaces.get({ workspace: view.spec.under });
				if (scope === undefined || !line.pathText.startsWith(scope.pathText)) continue;
				const right = line.workspace === scope.workspace;
				if (view.paths !== undefined && !right) touch(view, { table: "line", workspace: childOnPath(line, scope) });
				if ((right || view.spec.depth !== "here") && view.selects("thing", place.kind))
					touch(view, { table: "thing", thing: place.thing });
			}
		}
	}

	/**
	 * Line `line`'s row in every children list right above it (a view right in its parent: `here`), for every viewer:
	 * its own access (`ownAccess`) may have changed.
	 */
	#ownAccessOf(line: WorkspaceLine, touch: (view: View, candidate: Candidate) => void): void {
		for (const view of this.#here.get(line.parent) ?? []) {
			if (view.paths !== undefined || view.state.key === "server") {
				if (view.selects("line", line.kind)) touch(view, { table: "line", workspace: line.workspace });
			}
		}
	}

	/** Forgets every viewer's place keys at and below the workspace with path text `pathText` (index `under`). */
	#forgetPaths(pathText: WorkspacePath): void {
		for (const line of this.c.workspaces.index("under").get(pathText).values()) this.#forget(line.workspace);
	}

	/** Marks: its person's own map (when a view reads it), and the row in their views that read the mark. */
	#marks(b: ViewsCommit, touch: (view: View, candidate: Candidate) => void): void {
		for (const { before, after } of b.marks.values()) {
			const row = (after ?? before)!;
			const state = this.#viewers.get(`person/${row.person}`);
			const rows = state?.marks.get(row.mark);
			if (rows !== undefined) {
				if (after === undefined) rows.delete(row.row);
				else rows.set(row.row, markValue(after));
			}
			// No view of the person open: nothing reads the mark.
			if (state === undefined) continue;
			// Routed by where the row sits, as a write of it is (`#ancestors`: only the views whose scope can hold it),
			// to the person's views that read the mark and select its kind: a line's place, or a thing's.
			// A mark's row is a workspace's (its line) or a thing's (its place).
			const line = this.c.workspaces.get({ workspace: row.row as WorkspaceId });
			if (line !== undefined) {
				this.#ancestors(line.pathText, false, (view) => {
					if (view.state === state && view.readsMark(row.mark) && view.selects("line", line.kind))
						touch(view, { table: "line", workspace: line.workspace });
				});
				continue;
			}
			const placed = this.c.places.get({ thing: asThing(row.row) });
			const place = placed === undefined ? undefined : this.c.workspaces.get({ workspace: placed.workspace });
			if (placed === undefined || place === undefined) continue;
			this.#ancestors(place.pathText, true, (view) => {
				if (view.state === state && view.readsMark(row.mark) && view.selects("thing", placed.kind))
					touch(view, { table: "thing", thing: placed.thing });
			});
		}
	}

	/** Calls `visit` with every view scoped at the line at `pathText` or below it (index `under` holds the line too). */
	#scopedAtOrBelow(pathText: WorkspacePath, visit: (view: View) => void): void {
		for (const at of this.c.workspaces.index("under").get(pathText).values()) {
			for (const view of this.#here.get(at.workspace) ?? []) visit(view);
			for (const view of this.#deep.get(at.workspace) ?? []) visit(view);
		}
	}

	/**
	 * Calls `visit` with every view whose scope can hold a row at `pathText`: a line (`self` false: its parent's `here`
	 * views and every ancestor's deep ones) or a thing at that workspace (`self` true: its own `here` views, and the
	 * deep ones of it and every ancestor).
	 */
	#ancestors(pathText: WorkspacePath, self: boolean, visit: (view: View) => void): void {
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

/** The workspace right below `scope` on the path of `line`, a line below it (the path text holds the ids). */
function childOnPath(line: WorkspaceLine, scope: WorkspaceLine): WorkspaceId {
	// The first id of the line's path text below the scope's.
	return line.pathText.slice(scope.pathText.length).split("/", 1)[0]! as WorkspaceId;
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
		before.private === after.private &&
		before.parent === after.parent
	);
}

/**
 * A settle's befores when no commit changed anything (rows aged out of a time window, touches of things judged again):
 * every row is as it is.
 */
const NO_CHANGES: Befores = { lines: new Map(), places: new Map(), things: new Map(), marks: new Map() };

/** The rows and marks of commit `b` as they were before it. */
function beforesOf(b: ViewsCommit): Befores {
	const lines = new Map<WorkspaceId, WorkspaceLine | undefined>();
	for (const { before, after } of b.lines.values()) lines.set((before ?? after)!.workspace, before);
	const places = new Map<ThingId, PlaceLine | undefined>();
	for (const { before, after } of b.places.values()) places.set((before ?? after)!.thing, before);
	const things = new Map<ThingId, ThingLine | undefined>();
	for (const { before, after } of b.things.values()) things.set((before ?? after)!.thing, before);
	const marks = new Map<PersonId, Map<string, Map<ThingOrWorkspaceId, MarkValue | undefined>>>();
	for (const { before, after } of b.marks.values()) {
		const row = (before ?? after)!;
		nested(nested(marks, row.person), row.mark).set(row.row, before === undefined ? undefined : markValue(before));
	}
	return { lines, places, things, marks };
}

/**
 * A stored mark's value: a value of its mark's schema (a flag, a number or a text), which `MarkWrites.set` checked when
 * it was written; the column's own type is any JSON.
 */
function markValue(row: MarkLine): MarkValue {
	return row.value as MarkValue;
}

/** The map under `key` in `maps`, made when absent. */
function nested<K, J, V>(maps: Map<K, Map<J, V>>, key: K): Map<J, V> {
	let map = maps.get(key);
	if (map === undefined) {
		map = new Map();
		maps.set(key, map);
	}
	return map;
}

/** What one screen sees a registered Selection as: its viewer (the caller) and workspace (`under`). */
export type ViewFrame = { readonly viewer: ViewSpec["viewer"]; readonly under: WorkspaceId };

/**
 * One screen's attachment to a Selection's view (`Views.attach`): its source's observer, told the view's changes as the
 * owner's values (Chord's ordered source with `project`: each call applied at once), and the view it reads: what its
 * windows project through.
 */
export class ViewHold {
	readonly #views: Views;
	readonly observer: OrderedValueObserver<Ref>;
	readonly view: View;
	/** Its view's observer: each change one call of its source's observer. */
	readonly told: (op: ViewOp, rows: readonly Ref[]) => void;

	constructor(views: Views, observer: OrderedValueObserver<Ref>, view: View, context: Context) {
		this.#views = views;
		this.observer = observer;
		this.view = view;
		this.told = (op, rows) => observer.advance({ kind: "value", value: rows, ops: [op], retired: false }, context);
	}

	/** Lets go of it (`Views.detach`): a property, since Chord's ordered source calls an attachment's `detach` unbound. */
	readonly detach = (): void => {
		this.#views.detach(this);
	};

	/** Its view's rows now, in its order: the cached records themselves. */
	get value(): readonly Ref[] {
		return this.view.rows;
	}

	/** The row a page shows for `ref`, as its view now projects it. */
	project(ref: Ref): SelectionRow {
		return this.view.project(ref);
	}

	/** The row a children list shows for `line` (`View.projectChild`). */
	projectChild(line: WorkspaceLine): ChildRow {
		return this.view.projectChild(line);
	}
}

/** A view's key among the open views: its registered name and what its screen sees it as, built once. */
function viewKey(name: string, { viewer, under }: ViewFrame): string {
	return `${name}\n${under}\n${viewerKey(viewer)}`;
}

/** A viewer's key: its party's key (`person/<id>`, `group/<id>`, `agent/<session>`), or `server`. */
function viewerKey(viewer: ViewSpec["viewer"]): ViewerKey {
	return viewer.kind === "server" ? "server" : partyKey(viewer);
}

/** The view spec of registered Selection `registered` as `frame` sees it (none registered: one selecting nothing). */
function specOf(registered: ViewShape | undefined, { viewer, under }: ViewFrame): ViewSpec {
	return { ...(registered ?? NOTHING_REGISTERED), viewer, under };
}

/** What a forget of every workspace's place key matches: every path text starts with it. */
const EVERY_PATH = "" as WorkspacePath;

/** What a view of a Selection no plugin registers is opened with: it selects nothing (and holds nothing). */
const NOTHING_REGISTERED: ViewShape = { rows: { kind: "kinds", kinds: [] }, depth: "here", sort: [] };

/**
 * What a view is opened as: its name, its spec (`undefined`: no plugin registers the name), and whether the things
 * layer builds it itself (a children list's: no registration changes it, and it shows the workspaces toward its
 * viewer's presence too, inert).
 */
type Named = {
	readonly name: string;
	registered: ViewShape | undefined;
	readonly built: boolean;
};

/** What a view that does not resolve resolves to: nothing. */
const UNRESOLVED: Resolved = { lineKinds: new Set(), thingKinds: new Set(), marks: new Map(), texts: new Set() };

/** What a summary field's values are, by its schema (`SummaryField`: numbers or texts). */
type FieldType = "text" | "number";

/** The parts of a JSON Schema a summary field's type is read from (Chord's schemas: a type, or any of several). */
type FieldSchema = {
	readonly type?: unknown;
	readonly anyOf?: readonly FieldSchema[];
	readonly oneOf?: readonly FieldSchema[];
};

/** The types of the values `schema` accepts: its own `type` (a `lit` carries one beside its `const`), or its members'. */
function typesOf(schema: FieldSchema): FieldType[] {
	const members = schema.anyOf ?? schema.oneOf;
	if (members !== undefined) return members.flatMap(typesOf);
	return schema.type === "string" ? ["text"] : ["number"];
}
