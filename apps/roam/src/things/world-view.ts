// One open view of the World (target §14, "Views"; as the World page proved it): its rows are the cached records
// themselves, held by reference in one sorted array (8 bytes a slot): a workspace's line, or a thing's place (the thing
// at the workspace it lives in). Its order is computed from the record (a place's: from its thing's), its summary (read
// in its kind's summary in use) and its viewer's marks, never stored; what a page shows is made only for the rows a
// window holds (`project`).
//
// Built on open: its candidates (a plan over the cache's indexes when `where` gives one, else every candidate under its
// scope), admitted for its viewer by the World's rules (a line: a viewer with a role there, or, in a children list, on
// its viewer's paths to presence, inert; a thing: a viewer whose role on it, where it lives, gives a tick), kept by
// `where`, sorted once. After a commit the World touches the candidates a change can concern, or marks the view stale (built
// again at the end of that commit's `apply`).
//
// A time window in `where` (`within`) is measured against the view's moment, read from the World's clock once per
// build or settle. Time only turns a window false, so each row it keeps through one gets a time to be evaluated again
// (the World's timer queue, `expiries.ts`): the end of the earliest window it passes.
//
// Its observers are told each change as it is made (`ViewOp`, Chord's ops of an ordered source over the owner's values:
// a source with `project` reads each call against the array as it is then): a row taken out, put in, or replaced in its
// slot as one splice right after that splice, a build or a pass as the rows whole.
//
// A settle applies the touched rows one of two ways, by the cost of each. One by one: each found where it was by a
// binary search with the order it had before the commit (the commit's rows and marks before, `Befores`), then the same
// order takes the new record in its slot, any other goes out and in again by a binary search: about log2(n) comparisons
// for each of the k touched rows of a view of n. One pass: every held row tested once against the touched keys (a Map
// read, about a comparison's cost), the touched ones dropped and evaluated again, and the kept ones merged back (one
// comparison a held row): about n. So a settle takes the pass when k * log2(n) > n (a mass removal: an archive, a group
// taken out), else one by one. A view ordering by places takes the pass too (`settleWhole`) where a touched row stood in a
// place its viewer came to or left in the commit, or that is gone: a place's name is in a viewer's order only while they
// are present there, and only who is present now is known, so the order that row had can't be told.
//
// A comparison allocates nothing: the row being placed or found has its order computed once (`Decorated`); the row it
// is compared with is read field by field as far as the comparison needs, its records through reused keys, its viewer's
// marks from the viewer's own map (`ViewerState.marks`), the place names compared in parts. A text sort by name or
// place compares the folded names the records keep (`sort`), so "apple" comes before "Zebra".

import {
	type EpochMs,
	type KindName,
	NO_TIME,
	type OrderedValueOp,
	type PartyKey,
	type PersonId,
	type SelectionRowKey,
	type ThingId,
	type ThingOrWorkspaceId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { Caches, PlaceLine, ThingLine, WorkspaceLine } from "./caches.ts";
import type { Attention, RowSummary } from "./contract.ts";
import { foldName } from "./fold.ts";
import type { ChildRow, RowAccess } from "./lists.ts";
import { NOT_ASKED } from "./locate.ts";
import type { Mark, MarkValue } from "./marks.ts";
import type { PathsHold } from "./presence-paths.ts";
import type { Condition, SelectionRow, Sort, ViewSpec, Where } from "./selection-spec.ts";
import type { Summary } from "./summaries.ts";
import type { SummaryDeclaration } from "./summary.ts";
import { NO_PARENT } from "./tables.ts";

/** A row a view holds: a workspace's line, or a thing's place (the thing at the workspace it lives in). */
export type Ref = WorkspaceLine | PlaceLine;

/** A candidate row: a workspace's line, or a thing (at its place). */
export type Candidate =
	| { readonly table: "line"; readonly workspace: WorkspaceId }
	| { readonly table: "thing"; readonly thing: ThingId };

/** A viewer's key: its party's key (`person/<id>`, `group/<id>`, `agent/<session>`), or `server`. */
export type ViewerKey = PartyKey | "server";

/**
 * A viewer as the views keep it while one of its views is open: its key (its party key: `person/<id>`, `group/<id>`,
 * `agent/<session>`; or `server`), its spec form, whether it is the owner, the party keys presence is read for, its
 * marks the open views read (by mark, by row: what a comparison reads instead of the cache), and the place names of the
 * containers its views ordered rows by, as it may read them (`WorldReads.pathNames`).
 */
export type ViewerState = {
	readonly key: ViewerKey;
	readonly viewer: ViewSpec["viewer"];
	owner: boolean;
	parties: readonly PartyKey[];
	readonly marks: Map<string, Map<ThingOrWorkspaceId, MarkValue>>;
	readonly paths: Map<WorkspaceId, string>;
};

/** What a view reads of the World besides its caches. */
export type WorldReads = {
	readonly c: Caches;
	/** Whether `state` sees line `line` (a role there; the server every one). */
	seesLine(state: ViewerState, line: WorkspaceLine): boolean;
	/** Whether `state` sees thing `row` living in `workspace` (their role on it there gives a tick). */
	seesThing(state: ViewerState, row: ThingLine, workspace: WorkspaceId): boolean;
	/**
	 * The place key of `workspace` for viewer `state`: from below the root down to it, the folded name (`sort`) of each
	 * workspace the viewer is present in, with `apart`'s id after it, joined by `PATH_SEPARATOR`; nothing of one they
	 * aren't in, so what is in a hidden place stands in the nearest above it they are in. Memoized per viewer for
	 * containers.
	 */
	pathNames(state: ViewerState, workspace: WorkspaceId): string;
	/**
	 * What keeps line `line`, one viewer `state` is present in, apart from another of its name in their place keys: its own
	 * id where the workspace right above it is hidden from them (nothing in the key names that one), else `""`.
	 */
	apart(state: ViewerState, line: WorkspaceLine): string;
	/** `state`'s memoized place key of `workspace` (a container's), else `undefined`. */
	knownNames(state: ViewerState, workspace: WorkspaceId): string | undefined;
	/** Kind `kind`'s summary in use (a thing kind's or a workspace kind's). */
	summaryIn(kind: KindName): SummaryDeclaration | undefined;
	/** `row`'s summary in the shape of its kind's summary in use (`summaries.ts`), or none. */
	summaryOf(row: WorkspaceLine | ThingLine): Summary | null;
	/** Whether workspace kind `kind` is a leaf (it holds no workspaces: a session). */
	isLeaf(kind: KindName): boolean;
	/** Whether workspace kind `kind` holds workspaces: registered and no leaf (a move takes one into it). */
	holdsWorkspaces(kind: KindName): boolean;
	/** Line `line`'s own access as viewer `state` is shown it in a children list (`RowAccess`). */
	ownAccess(state: ViewerState, line: WorkspaceLine): RowAccess;
	/** Now, by the World's clock (`expiries.ts`): what a view's time windows are measured against. */
	now(): EpochMs;
	/** Sets when `view`'s row `candidate` is due to be evaluated again as its time window ends (`undefined`: never). */
	expire(view: View, candidate: Candidate, at: EpochMs | undefined): void;
	/** Drops every time `view` set (`expire`): it builds again or closes. */
	dropExpiries(view: View): void;
	/** Reports an observer that threw (the others are still told). */
	report(error: unknown): void;
};

/** A change of a view's rows as its observers are told it, right after it is made (see the file's head). */
export type ViewOp = OrderedValueOp<Ref>;

/** An observer of a view: told each change (`ViewOp`) with the view's rows as they are after it. */
export type ViewObserver = (op: ViewOp, rows: readonly Ref[]) => void;

/**
 * What a view selects, resolved at open: the workspace kinds (`"every"`: every line, of a registered kind or not: a
 * children list's level) and thing kinds, and the marks it reads by name.
 */
export type Resolved = {
	readonly lineKinds: ReadonlySet<KindName> | "every";
	readonly thingKinds: ReadonlySet<KindName>;
	readonly marks: ReadonlyMap<string, Mark>;
	/** The summary fields it sorts by whose values are texts (every selected kind's schema says so). */
	readonly texts: ReadonlySet<string>;
};

/**
 * The rows and marks one commit changed, as they were before it (`undefined`: absent): what a settle finds the rows it
 * holds by, since their order was computed from these.
 */
export type Befores = {
	readonly lines: ReadonlyMap<WorkspaceId, WorkspaceLine | undefined>;
	/** By thing: its place before (`undefined`: it had none). */
	readonly places: ReadonlyMap<ThingId, PlaceLine | undefined>;
	readonly things: ReadonlyMap<ThingId, ThingLine | undefined>;
	/** By person, then mark, then row. */
	readonly marks: ReadonlyMap<PersonId, ReadonlyMap<string, ReadonlyMap<ThingOrWorkspaceId, MarkValue | undefined>>>;
};

/** What a spec that no longer resolves selects: nothing. */
const NOTHING: Resolved = { lineKinds: new Set(), thingKinds: new Set(), marks: new Map(), texts: new Set() };

/** What joins the names of a place's path: below every character a name holds. */
export const PATH_SEPARATOR = "\u0001";

/**
 * Whether `ref` is a thing's place: a view holds two cached tables' records, told apart by the column only places
 * have (the tables' stored row shapes: a version of either that changed it would change this).
 */
export function isThing(ref: Ref): ref is PlaceLine {
	return "thing" in ref;
}

/** What a view did: the counted tests read it (plain numbers, no telemetry: one is added per comparison). */
export type ViewCounts = {
	/** Orders computed once (`Decorated`). */
	decorated: number;
	/** Comparisons of a held row with a decorated one (searches, merges). */
	compared: number;
	/** Comparisons of two decorated rows (the sorts of a build and of a pass's rows anew). */
	sorted: number;
	/** Candidates evaluated (a build's, a settle's). */
	evaluated: number;
	/** Rows a commit named to it, each as often as it did (`touch`). */
	touched: number;
	/** Candidates walked under a line a commit reached (`candidatesAt`). */
	walked: number;
	passes: number;
};

/** A missing number: sorts last both ways (no stored number is infinite: facts, summaries and marks are JSON). */
const MISSING = Number.POSITIVE_INFINITY;

/** A touched candidate: evaluated again, or (`swap`) only its new record taken in its slot. */
type Touch = { readonly candidate: Candidate; readonly swap: boolean };

/** A row with its order computed once: the row being placed or found, and every row of a build's sort. */
type Decorated = {
	readonly ref: Ref;
	readonly g: string;
	readonly n1: number;
	readonly s1: string;
	readonly n2: number;
	readonly s2: string;
	readonly t: string;
	/** The key: a line's id or a thing's (the ids share one space). */
	readonly id: ThingOrWorkspaceId;
};

/**
 * A key sort, resolved once: a fact, a summary's field (a number, or a text: `text`, ascending) or a mark, and its
 * direction.
 */
type NumberKey =
	| { readonly kind: "fact"; readonly field: "touchedAt" | "madeAt"; readonly desc: boolean }
	| { readonly kind: "summary"; readonly field: string; readonly text: boolean; readonly desc: boolean }
	| { readonly kind: "mark"; readonly name: string; readonly desc: boolean };

/** A text sort key. */
type TextSort = Extract<Sort, { readonly by: "name" | "kind" | "where" }>;

/** A time window condition. */
type Window = Extract<Condition, { readonly op: "within" }>;

/** One view, for one spec. */
export class View {
	/** Its key among the open views (its spec's, made once by its opener). */
	readonly id: string;
	spec: ViewSpec;
	readonly state: ViewerState;
	/**
	 * Its viewer's paths to presence, for a children list (`presence-paths.ts`): a line it doesn't see but that leads
	 * toward where its viewer is present is a row too, inert. `undefined`: only the lines it sees.
	 */
	readonly paths: PathsHold | undefined;
	resolved: Resolved;
	/** The row fields its where, sort and group read (a change of another field leaves its order alike). */
	reads: ReadonlySet<string> = new Set();
	readonly counts: ViewCounts = {
		decorated: 0,
		compared: 0,
		sorted: 0,
		evaluated: 0,
		touched: 0,
		walked: 0,
		passes: 0,
	};
	/** Whether its spec no longer resolves (a mark or a summary field no longer declared): it holds nothing. */
	#unresolved = false;
	/** The sorts' comparator, counted (one function for its life: a sort allocates no comparator). */
	readonly #sortOrder = (a: Decorated, b: Decorated): number => {
		this.counts.sorted++;
		return compareDecorated(a, b);
	};
	readonly #w: WorldReads;
	#numbers: readonly NumberKey[] = [];
	#text: TextSort | undefined;
	/** The time windows its `where` holds: a row it keeps through one is evaluated again as the window ends. */
	#windows: readonly Window[] = [];
	/**
	 * The moment its time windows are measured against: read once per build or settle (`WorldReads.now`), only while it
	 * has windows.
	 */
	#now = NO_TIME;
	/** Its rows, in its order: the cached records themselves. */
	rows: Ref[] = [];
	/** Told each change as it is made (see the file's head). */
	readonly observers = new Set<ViewObserver>();
	/** The touched lines and things, by id. */
	readonly #touches = new Map<ThingOrWorkspaceId, Touch>();
	/** While a settle looks rows up where they were: the commit's rows, and its viewer's marks before. */
	#old: Befores | undefined;
	#oldMarks: ReadonlyMap<string, ReadonlyMap<string, MarkValue | undefined>> | undefined;
	/** The keys its comparisons read records by, reused (a cached table's `get` reads its key and keeps nothing). */
	readonly #thingKey: { thing: ThingId } = { thing: NOT_ASKED.thing };
	readonly #lineKey: { workspace: WorkspaceId } = { workspace: NO_PARENT };

	constructor(
		id: string,
		spec: ViewSpec,
		resolved: Resolved,
		state: ViewerState,
		world: WorldReads,
		paths?: PathsHold,
	) {
		this.id = id;
		this.spec = spec;
		this.resolved = resolved;
		this.state = state;
		this.paths = paths;
		this.#w = world;
		this.#derive();
	}

	/** Its sort keys and the fields it reads, from its spec. */
	#derive(): void {
		const spec = this.spec;
		this.#numbers = spec.sort.flatMap((sort): NumberKey[] => {
			const desc = sort.dir === "desc";
			if (sort.by === "mark") return [{ kind: "mark", name: sort.mark, desc }];
			if (sort.by === "summary") {
				return [{ kind: "summary", field: sort.field, text: this.resolved.texts.has(sort.field), desc }];
			}
			if (sort.by === "touchedAt" || sort.by === "madeAt") return [{ kind: "fact", field: sort.by, desc }];
			return [];
		});
		this.#text = spec.sort.find(isText);
		this.#windows = conditionsOf(spec.where).filter(isWindow);
		const reads = new Set<string>(["name", "kind"]);
		for (const condition of conditionsOf(spec.where)) {
			if (condition.op === "within" || condition.op === "before") reads.add(condition.field);
			if (condition.op === "attention") reads.add("attention");
		}
		for (const sort of spec.sort) {
			if (sort.by === "summary") reads.add(`${SUMMARY}${sort.field}`);
			else if (sort.by !== "mark") reads.add(sort.by);
		}
		if (spec.group === "where") reads.add("where");
		this.reads = reads;
	}

	/**
	 * Takes spec `spec` (its registration changed: the same viewer and workspace) resolved as `resolved` (`undefined`: it
	 * no longer resolves, and holds nothing); built again by the World.
	 */
	respec(spec: ViewSpec, resolved: Resolved | undefined): void {
		this.spec = spec;
		this.redeclare(resolved);
	}

	/** Whether it selects rows of workspace kind (`line`) or thing kind (`thing`) `kind`. */
	selects(table: Candidate["table"], kind: KindName): boolean {
		if (table === "thing") return this.resolved.thingKinds.has(kind);
		const { lineKinds } = this.resolved;
		return lineKinds === "every" || lineKinds.has(kind);
	}

	/** Whether it reads the viewer's mark `name`. */
	readsMark(name: string): boolean {
		return this.resolved.marks.has(name);
	}

	/** Its spec resolved again (`undefined`: it no longer resolves, and holds nothing); built again by the World. */
	redeclare(resolved: Resolved | undefined): void {
		this.#unresolved = resolved === undefined;
		this.resolved = resolved ?? NOTHING;
		// Its keys follow what the spec resolves to (a summary field a text or a number).
		this.#derive();
	}

	/**
	 * Builds its rows from scratch (on open, and when stale): its candidates evaluated, sorted once; its observers told
	 * the rows whole (also the same records: what they show may have changed; a window reads them whole, O(its rows)).
	 * The times its rows set before are dropped, and each row kept through a window sets its own anew.
	 */
	build(): void {
		this.#touches.clear();
		this.#w.dropExpiries(this);
		this.#readNow();
		const decorated: Decorated[] = [];
		if (!this.#unresolved) {
			for (const candidate of this.candidates()) {
				const ref = this.#evaluate(candidate);
				if (ref !== undefined) decorated.push(this.#decorate(ref));
			}
		}
		decorated.sort(this.#sortOrder);
		this.rows = decorated.map(({ ref }) => ref);
		this.#tell(["r", this.rows]);
	}

	/** Tells each observer `op` (just made); one that throws is reported. */
	#tell(op: ViewOp): void {
		for (const observer of [...this.observers]) {
			try {
				observer(op, this.rows);
			} catch (error) {
				this.#w.report(error);
			}
		}
	}

	/** Its candidates: a plan over the cache's indexes when `where` gives one, else every candidate under its scope. */
	*candidates(): Generator<Candidate> {
		const { c } = this.#w;
		const scope = c.workspaces.get({ workspace: this.spec.under });
		if (scope === undefined) return;
		const planned = this.#plan(scope);
		if (planned !== undefined) {
			for (const workspace of planned) yield { table: "line", workspace };
			return;
		}
		yield* this.#candidatesUnder(scope, scope);
	}

	/** Reads now as its time windows' moment, when it has any. */
	#readNow(): void {
		if (this.#windows.length > 0) this.#now = this.#w.now();
	}

	/**
	 * The plan of a `here` view of lines whose `where` is an `or` of plannable conditions: `within` on `touchedAt` walks
	 * the scope's lines newest first down to the window's start (ordered index `recent`), `attention` reads index
	 * `attentive`, the viewer's marks its own map; the ids, each once. `undefined`: no plan.
	 */
	#plan(scope: WorkspaceLine): Set<WorkspaceId> | undefined {
		const where = this.spec.where;
		if (this.spec.depth !== "here" || this.resolved.thingKinds.size > 0 || where === undefined) return undefined;
		// An `and` plans through any one of its conditions (the row is evaluated against all of them anyway).
		if (where.op === "and") {
			for (const condition of where.conditions) {
				const ids = new Set<WorkspaceId>();
				if (this.#planOf(condition, scope, ids)) return ids;
			}
			return undefined;
		}
		const ids = new Set<WorkspaceId>();
		for (const condition of where.op === "or" ? where.conditions : [where]) {
			if (!this.#planOf(condition, scope, ids)) return undefined;
		}
		return ids;
	}

	#planOf(condition: Condition, scope: WorkspaceLine, ids: Set<WorkspaceId>): boolean {
		const { c } = this.#w;
		const under = scope.workspace;
		const markedHere = (mark: string) => {
			for (const row of this.state.marks.get(mark)?.keys() ?? []) {
				// A thing's mark finds no line: only a workspace's row is a candidate here.
				const workspace = row as WorkspaceId;
				if (c.workspaces.get({ workspace })?.parent === under) ids.add(workspace);
			}
		};
		switch (condition.op) {
			case "within": {
				if (condition.field !== "touchedAt") return false;
				for (const row of c.workspaces.ordered("recent").rows(under)) {
					if (!inWindow(row.touchedAt, condition, this.#now)) break;
					ids.add(row.workspace);
				}
				return true;
			}
			case "attention":
				for (const value of condition.values) {
					for (const row of c.workspaces.index("attentive").get(under, value).values()) ids.add(row.workspace);
				}
				return true;
			case "mine": {
				// Only a value other than the fallback has rows to read.
				const mark = this.resolved.marks.get(condition.mark)!;
				if (condition.value === mark.fallback) return false;
				markedHere(condition.mark);
				return true;
			}
			case "before":
				markedHere(condition.mark);
				return true;
		}
	}

	/** The candidates at or under line `line` (inside its scope `scope`) that its scope holds. */
	*#candidatesUnder(line: WorkspaceLine, scope: WorkspaceLine): Generator<Candidate> {
		const { c } = this.#w;
		const here = this.spec.depth === "here";
		const { lineKinds } = this.resolved;
		const groups =
			lineKinds === "every"
				? [
						here
							? c.workspaces.index("children").get(scope.workspace)
							: c.workspaces.index("under").get(line.pathText),
					]
				: [...lineKinds].map((kind) =>
						here
							? c.workspaces.index("childrenOf").get(scope.workspace, kind)
							: c.workspaces.index("underOf").get(line.pathText, kind),
					);
		for (const rows of groups) {
			for (const row of rows.values())
				if (row.workspace !== scope.workspace) yield { table: "line", workspace: row.workspace };
		}
		if (this.resolved.thingKinds.size === 0) return;
		const places = here ? [scope] : c.workspaces.index("under").get(line.pathText).values();
		for (const place of places) {
			if (this.spec.depth === "below" && this.#w.isLeaf(place.kind)) continue;
			for (const { thing, kind } of c.places.index("here").get(place.workspace).values()) {
				if (this.resolved.thingKinds.has(kind)) yield { table: "thing", thing };
			}
		}
	}

	/**
	 * The candidates a change at line `line`, inside a deep view's scope and not the scope itself, can reach: the line, if
	 * it selects its kind, and every one under it.
	 */
	*candidatesAt(line: WorkspaceLine): Generator<Candidate> {
		const scope = this.#w.c.workspaces.get({ workspace: this.spec.under });
		if (scope === undefined) return;
		for (const candidate of this.#candidatesUnder(line, scope)) {
			this.counts.walked++;
			yield candidate;
		}
	}

	/**
	 * Touches `candidate`: evaluated again at the next settle, or (`swap`: no field it reads changed) its new record
	 * only takes the old one's slot; a touch to evaluate wins over a swap.
	 */
	touch(candidate: Candidate, swap: boolean): void {
		this.counts.touched++;
		const id = candidateKey(candidate);
		const known = this.#touches.get(id);
		if (known !== undefined && (swap || !known.swap)) return;
		this.#touches.set(id, { candidate, swap });
	}

	/**
	 * Applies what was touched, one by one or in one pass (the file's head), its observers told each change.
	 * `befores`: the commit's rows and marks before it.
	 */
	settle(befores: Befores): void {
		const k = this.#touches.size;
		if (k === 0) return;
		this.#readNow();
		// The view's size after the settle at most: an empty view filled by many rows is one sorted batch too.
		const n = this.rows.length + k;
		if (k * Math.log2(n + 1) > n) this.#pass();
		else this.#oneByOne(befores);
	}

	/**
	 * Applies what was touched in one pass, looking for no row by the order it had: a commit after which that order can't
	 * be told (the file's head).
	 */
	settleWhole(): void {
		this.#readNow();
		this.#pass();
	}

	/**
	 * Each touched row found where it was (by its order before), evaluated now, and moved only if its order changed;
	 * each splice told right after it.
	 */
	#oneByOne(befores: Befores): void {
		const touches = this.#takeTouches();
		const rows = this.rows;
		const out: number[] = [];
		const inserts: Ref[] = [];
		this.#old = befores;
		this.#oldMarks = this.state.viewer.kind === "person" ? befores.marks.get(this.state.viewer.person) : undefined;
		const found = touches.map(({ candidate }) => {
			const old = this.#oldRef(candidate, befores);
			return old === undefined ? -1 : this.#find(rows, old);
		});
		const olds = found.map((at) => (at >= 0 ? this.#decorate(rows[at]!) : undefined));
		this.#old = undefined;
		this.#oldMarks = undefined;
		touches.forEach(({ candidate, swap }, i) => {
			const at = found[i]!;
			if (swap) {
				const now = this.#refOf(candidate);
				if (at >= 0 && now !== undefined) rows[at] = now;
				return;
			}
			const next = this.#evaluate(candidate);
			if (at < 0 && next === undefined) return;
			if (at >= 0 && next !== undefined && this.#compare(next, olds[i]!) === 0) {
				// The same place: the record taken in its slot (a page sees a change only if a shown field did).
				rows[at] = next;
				this.#tell(["p", [], at, 1, [next]]);
				return;
			}
			if (at >= 0) out.push(at);
			if (next !== undefined) inserts.push(next);
		});
		out.sort((a, b) => b - a);
		for (const at of out) {
			rows.splice(at, 1);
			this.#tell(["p", [], at, 1, []]);
		}
		for (const ref of inserts) {
			const at = this.#place(rows, this.#decorate(ref));
			rows.splice(at, 0, ref);
			this.#tell(["p", [], at, 0, [ref]]);
		}
	}

	/**
	 * One pass: every held row tested against the touched keys (a swap takes its new record, any other touched row is
	 * dropped), the dropped and the new ones evaluated, sorted, and merged back; told as the rows whole when anything
	 * changed.
	 */
	#pass(): void {
		this.counts.passes++;
		const touches = this.#touches;
		const kept: Ref[] = [];
		// A touched row held: what it shows may have changed though its record is the same (a place whose thing
		// changed, a mark behind it).
		let touchedHeld = false;
		for (const ref of this.rows) {
			const touch = touches.get(isThing(ref) ? ref.thing : ref.workspace);
			if (touch === undefined) kept.push(ref);
			else {
				if (!touch.swap) touchedHeld = true;
				if (touch.swap) kept.push(this.#refOf(touch.candidate) ?? ref);
			}
		}
		const added: Decorated[] = [];
		for (const { candidate, swap } of this.#takeTouches()) {
			if (swap) continue;
			const ref = this.#evaluate(candidate);
			if (ref !== undefined) added.push(this.#decorate(ref));
		}
		added.sort(this.#sortOrder);
		const merged: Ref[] = [];
		let j = 0;
		for (const ref of kept) {
			while (j < added.length && this.#compare(ref, added[j]!) > 0) merged.push(added[j++]!.ref);
			merged.push(ref);
		}
		while (j < added.length) merged.push(added[j++]!.ref);
		const before = this.rows;
		this.rows = merged;
		if (touchedHeld || !sameRefs(before, merged)) this.#tell(["r", merged]);
	}

	/** The touches, taken (each once), cleared. */
	#takeTouches(): Touch[] {
		const touches = [...this.#touches.values()];
		this.#touches.clear();
		return touches;
	}

	/** The record a candidate was before the commit: its line or place before (`befores`), else now. */
	#oldRef(candidate: Candidate, befores: Befores): Ref | undefined {
		if (candidate.table === "line") {
			return befores.lines.has(candidate.workspace)
				? befores.lines.get(candidate.workspace)
				: this.#refOf(candidate);
		}
		return befores.places.has(candidate.thing) ? befores.places.get(candidate.thing) : this.#refOf(candidate);
	}

	/** The record of `candidate` now. */
	#refOf(candidate: Candidate): Ref | undefined {
		const { c } = this.#w;
		return candidate.table === "line"
			? c.workspaces.get({ workspace: candidate.workspace })
			: c.places.get({ thing: candidate.thing });
	}

	/** The place of `ref` among `rows` by its order (before, inside a lookup): -1 when it is not there. */
	#find(rows: readonly Ref[], ref: Ref): number {
		const at = this.#place(rows, this.#decorate(ref));
		const found = rows[at];
		return found !== undefined && sameRow(found, ref) ? at : -1;
	}

	/** Where a row of order `d` goes in `rows`: the first place whose row does not sort before it (a binary search). */
	#place(rows: readonly Ref[], d: Decorated): number {
		let low = 0;
		let high = rows.length;
		while (low < high) {
			const middle = (low + high) >>> 1;
			if (this.#compare(rows[middle]!, d) < 0) low = middle + 1;
			else high = middle;
		}
		return low;
	}

	/**
	 * `ref`'s order against `d`'s (negative: before it): `ref`'s group, numbers, text and key read field by field, only
	 * as far as they decide, allocating nothing.
	 */
	#compare(ref: Ref, d: Decorated): number {
		this.counts.compared++;
		const thing = isThing(ref);
		const id = thing ? ref.thing : ref.workspace;
		const row = this.#rowOf(ref);
		if (row === undefined) return compareIds(id, d.id);
		const at = thing ? ref.workspace : ref.parent;
		if (this.spec.group !== undefined) {
			const order = this.spec.group === "kind" ? compareText(row.kind, d.g) : this.#comparePlace(at, "", d.g);
			if (order !== 0) return order;
		}
		for (let i = 0; i < this.#numbers.length; i++) {
			const key = this.#numbers[i]!;
			const n = this.#value(key, id, row);
			const other = i === 0 ? d.n1 : d.n2;
			if (n !== other) return n < other ? -1 : 1;
			const order = compareText(this.#textKey(key, row), i === 0 ? d.s1 : d.s2);
			if (order !== 0) return order;
		}
		if (this.#text !== undefined) {
			const order = this.#compareText(this.#text, ref, at, row, d.t);
			if (order !== 0) return order;
		}
		return compareIds(id, d.id);
	}

	/** Text sort `sort` of row `ref` (at `at`, its fields `row`) against `other`, building no text. */
	#compareText(sort: TextSort, ref: Ref, at: WorkspaceId, row: WorkspaceLine | ThingLine, other: string): number {
		switch (sort.by) {
			case "name":
				return compareText(row.sort, other);
			case "kind":
				return compareText(row.kind, other);
			case "where":
				// The names down to the row, the row's own last (a line's from its own record, as its own place key).
				if (isThing(ref)) return this.#comparePlace(at, row.sort, other);
				if (ref.parent === NO_PARENT) return compareText("", other);
				return compareJoined(this.#placeNames(ref.parent), ref.sort, this.#w.apart(this.state, ref), "", other);
		}
	}

	/**
	 * The place key of workspace `workspace` for its viewer (`WorldReads.pathNames`), then `tail` (`""`: none), against
	 * `other`: a container's is kept, a leaf's is its parent's and its own part (its line before, inside a lookup),
	 * compared in parts.
	 */
	#comparePlace(workspace: WorkspaceId, tail: string, other: string): number {
		const known = this.#containerKey(workspace);
		if (known !== undefined) return compareJoined(known, tail, "", "", other);
		const line = this.#lineOf(workspace);
		if (line === undefined || line.parent === NO_PARENT) return compareJoined(tail, "", "", "", other);
		const above = this.#w.pathNames(this.state, line.parent);
		if (!this.#w.seesLine(this.state, line)) return compareJoined(above, tail, "", "", other);
		return compareJoined(above, line.sort, this.#w.apart(this.state, line), tail, other);
	}

	/** The place key of workspace `workspace` (see `#comparePlace`), built: a decorated row's. */
	#placeNames(workspace: WorkspaceId): string {
		const known = this.#containerKey(workspace);
		if (known !== undefined) return known;
		const line = this.#lineOf(workspace);
		if (line === undefined || line.parent === NO_PARENT) return "";
		const above = this.#w.pathNames(this.state, line.parent);
		return this.#w.seesLine(this.state, line) ? join(above, line.sort, this.#w.apart(this.state, line)) : above;
	}

	/**
	 * The place key of `workspace` when it holds workspaces, memoized for its viewer (made at the first comparison that
	 * reads it, then read: no comparison builds one), else `undefined`: a leaf (its key built from its parent's, in
	 * parts), or a workspace this commit changed, read as it was inside a lookup.
	 */
	#containerKey(workspace: WorkspaceId): string | undefined {
		const known = this.#w.knownNames(this.state, workspace);
		if (known !== undefined || this.#old?.lines.has(workspace) === true) return known;
		const holds = this.#w.c.workspaces.index("children").get(workspace).size > 0;
		return holds ? this.#w.pathNames(this.state, workspace) : undefined;
	}

	/** Workspace `workspace`'s line: before the commit inside a lookup, else now. */
	#lineOf(workspace: WorkspaceId): WorkspaceLine | undefined {
		if (this.#old?.lines.has(workspace)) return this.#old.lines.get(workspace);
		this.#lineKey.workspace = workspace;
		return this.#w.c.workspaces.get(this.#lineKey);
	}

	/**
	 * `ref` with its order computed once (from its record, its thing's, its viewer's marks; before, inside a lookup):
	 * counted, a comparison's.
	 */
	#decorate(ref: Ref): Decorated {
		this.counts.decorated++;
		return this.#orderOf(ref);
	}

	/** `ref` with its order computed (see `#decorate`; a projection's, not counted). */
	#orderOf(ref: Ref): Decorated {
		const thing = isThing(ref);
		const id = thing ? ref.thing : ref.workspace;
		const row = this.#rowOf(ref);
		if (row === undefined) return { ref, g: "", n1: 0, s1: "", n2: 0, s2: "", t: "", id };
		const at = thing ? ref.workspace : ref.parent;
		const n1 = this.#numbers[0];
		const n2 = this.#numbers[1];
		return {
			ref,
			g: this.spec.group === undefined ? "" : this.spec.group === "kind" ? row.kind : this.#placeNames(at),
			n1: n1 === undefined ? 0 : this.#value(n1, id, row),
			s1: n1 === undefined ? "" : this.#textKey(n1, row),
			n2: n2 === undefined ? 0 : this.#value(n2, id, row),
			s2: n2 === undefined ? "" : this.#textKey(n2, row),
			t: this.#text === undefined ? "" : this.#textOf(this.#text, ref, at, row),
			id,
		};
	}

	/**
	 * A key's text (`SelectionRow`'s `s`): a text summary field's value folded as names are (`""`: missing, which its
	 * number part orders last), `""` for every other key.
	 */
	#textKey(key: NumberKey, row: WorkspaceLine | ThingLine): string {
		if (key.kind !== "summary" || !key.text) return "";
		const summary = this.summaryOf(row);
		return summary === null ? "" : foldedField(summary, key.field);
	}

	/** A key's number (a descending one negated; missing: last either way; a present text 0, its text deciding). */
	#value(key: NumberKey, id: ThingOrWorkspaceId, row: WorkspaceLine | ThingLine): number {
		const n = this.#number(key, id, row);
		// `0 - n`, not `-n`: a descending 0 stays 0 (a row's order field is JSON, which has no -0).
		return n === MISSING ? MISSING : key.desc ? 0 - n : n;
	}

	/** The record whose fields `ref` shows: the line itself, a place's thing (before, inside a lookup). */
	#rowOf(ref: Ref): WorkspaceLine | ThingLine | undefined {
		if (!isThing(ref)) return ref;
		if (this.#old?.things.has(ref.thing)) return this.#old.things.get(ref.thing);
		this.#thingKey.thing = ref.thing;
		return this.#w.c.things.get(this.#thingKey);
	}

	/**
	 * Its row for `candidate` now: the record, or `undefined` (gone, out of scope, not seen, filtered out). With time
	 * windows, the row's time to be evaluated again is set too: the end of the earliest window it passes when kept,
	 * none otherwise (time only takes rows out: a row not kept needs none).
	 */
	#evaluate(candidate: Candidate): Ref | undefined {
		const ref = this.#keptRef(candidate);
		if (this.#windows.length > 0) {
			// A kept row has its record (a place's thing, read once more from the cache: a keyed read).
			this.#w.expire(this, candidate, ref === undefined ? undefined : this.#windowEnd(this.#rowOf(ref)!));
		}
		return ref;
	}

	/** The end of the earliest of its time windows `row` passes now, or none. */
	#windowEnd(row: WorkspaceLine | ThingLine): EpochMs | undefined {
		let end: number | undefined;
		for (const window of this.#windows) {
			const value = this.#field(window.field, row);
			if (value === undefined || !inWindow(value, window, this.#now)) continue;
			if (end === undefined || value + window.ms < end) end = value + window.ms;
		}
		// A field's time plus a window's length: a time (a summary's number field holds one too). Cast, not `epochOf`: an
		// end rounded down would fire before the row leaves its window.
		return end as EpochMs | undefined;
	}

	/** The record `candidate` is a row of the view by now (in scope, seen, kept by `where`), or `undefined`. */
	#keptRef(candidate: Candidate): Ref | undefined {
		this.counts.evaluated++;
		const { c } = this.#w;
		if (candidate.table === "line") {
			const line = c.workspaces.get({ workspace: candidate.workspace });
			if (line === undefined || !this.selects("line", line.kind) || !this.#inScopeLine(line)) return undefined;
			if (!this.#w.seesLine(this.state, line) && this.paths?.has(line.workspace) !== true) return undefined;
			return this.#kept(candidate.workspace, line) ? line : undefined;
		}
		const row = c.things.get({ thing: candidate.thing });
		if (row === undefined || !this.resolved.thingKinds.has(row.kind)) return undefined;
		const placed = c.places.get({ thing: candidate.thing });
		const place = placed === undefined ? undefined : c.workspaces.get({ workspace: placed.workspace });
		if (placed === undefined || place === undefined || !this.holdsThingsOf(place)) return undefined;
		if (!this.#w.seesThing(this.state, row, placed.workspace)) return undefined;
		return this.#kept(candidate.thing, row) ? placed : undefined;
	}

	#inScopeLine(line: WorkspaceLine): boolean {
		if (this.spec.depth === "here") return line.parent === this.spec.under;
		if (line.workspace === this.spec.under) return false;
		const scope = this.#w.c.workspaces.get({ workspace: this.spec.under });
		return scope !== undefined && line.pathText.startsWith(scope.pathText);
	}

	/** Whether what lives in workspace `place` is in its scope. */
	holdsThingsOf(place: WorkspaceLine): boolean {
		if (this.spec.depth === "here") return place.workspace === this.spec.under;
		if (this.spec.depth === "below" && this.#w.isLeaf(place.kind)) return false;
		const scope = this.#w.c.workspaces.get({ workspace: this.spec.under });
		return scope !== undefined && place.pathText.startsWith(scope.pathText);
	}

	/** Whether `where` keeps the row `id` (a line's id, a thing's), record `row`. */
	#kept(id: ThingOrWorkspaceId, row: WorkspaceLine | ThingLine): boolean {
		const where = this.spec.where;
		if (where === undefined) return true;
		switch (where.op) {
			case "or":
				return where.conditions.some((each) => this.#test(each, id, row));
			case "and":
				return where.conditions.every((each) => this.#test(each, id, row));
			default:
				return this.#test(where, id, row);
		}
	}

	#test(condition: Condition, id: ThingOrWorkspaceId, row: WorkspaceLine | ThingLine): boolean {
		switch (condition.op) {
			case "within": {
				const value = this.#field(condition.field, row);
				return value !== undefined && inWindow(value, condition, this.#now);
			}
			case "attention":
				return condition.values.includes(row.attention as Attention);
			case "mine":
				return this.#mark(condition.mark, id) === condition.value;
			case "before":
				return this.#before(condition.mark, condition.field, id, row);
		}
	}

	/** A number field of `row`: a fact, or its summary's in its kind's summary in use (`undefined`: missing). */
	#field(field: string, row: WorkspaceLine | ThingLine): number | undefined {
		if (field === "touchedAt") return row.touchedAt;
		if (field === "madeAt") return row.madeAt;
		const summary = this.summaryOf(row);
		const value = summary === null ? undefined : summary[field.slice(SUMMARY.length)];
		return typeof value === "number" ? value : undefined;
	}

	/** `row`'s summary as lists show it: in its kind's summary in use, read in that shape (`summaries.ts`), or none. */
	summaryOf(row: WorkspaceLine | ThingLine): Summary | null {
		return this.#w.summaryOf(row);
	}

	/**
	 * Its viewer's value of mark `name` on row `row` (a line's id, a thing's): its own map's, else the fallback; inside
	 * a lookup, the value before the commit.
	 */
	#mark(name: string, row: ThingOrWorkspaceId): MarkValue {
		const fallback = this.resolved.marks.get(name)!.fallback;
		const before = this.#oldMarks?.get(name);
		if (before?.has(row) === true) return before.get(row) ?? fallback;
		return this.state.marks.get(name)?.get(row) ?? fallback;
	}

	/** Whether its viewer's (number) mark `name` on the row is before the row's `field` (at its fallback: no). */
	#before(name: string, field: string, id: ThingOrWorkspaceId, row: WorkspaceLine | ThingLine): boolean {
		const stored = this.#mark(name, id);
		const value = this.#field(field, row);
		return typeof stored === "number" && value !== undefined && stored !== this.resolved.marks.get(name)!.fallback
			? stored < value
			: false;
	}

	/** A number key's value for row `id` (record `row`), read in place (no text built). */
	#number(key: NumberKey, id: ThingOrWorkspaceId, row: WorkspaceLine | ThingLine): number {
		switch (key.kind) {
			case "mark": {
				const value = this.#mark(key.name, id);
				return typeof value === "boolean" ? (value ? 1 : 0) : typeof value === "number" ? value : MISSING;
			}
			case "fact":
				return row[key.field];
			case "summary": {
				const value = this.summaryOf(row)?.[key.field];
				if (key.text) return typeof value === "string" ? 0 : MISSING;
				return typeof value === "number" ? value : MISSING;
			}
		}
	}

	#textOf(sort: TextSort, ref: Ref, at: WorkspaceId, row: WorkspaceLine | ThingLine): string {
		switch (sort.by) {
			case "name":
				return row.sort;
			case "kind":
				return row.kind;
			case "where":
				// The names down to the row, the row's own last (a line's from its own record).
				if (isThing(ref)) return join(this.#placeNames(at), row.sort, "");
				return ref.parent === NO_PARENT
					? ""
					: join(this.#placeNames(ref.parent), ref.sort, this.#w.apart(this.state, ref));
		}
	}

	/**
	 * The row a page shows for `ref` (a window's rows only): id, its order's fields (`SelectionRow`, as the comparisons
	 * read them), place, kind, name, facts, summary, marks it reads.
	 */
	project(ref: Ref): SelectionRow {
		const thing = isThing(ref);
		const row = this.#rowOf(ref)!;
		const id = thing ? ref.thing : ref.workspace;
		const marks = this.#marksOn(id);
		const { g, n1, s1, n2, s2, t } = this.#orderOf(ref);
		return {
			row: id,
			g,
			m1: n1 === MISSING,
			n1: n1 === MISSING ? 0 : n1,
			s1,
			m2: n2 === MISSING,
			n2: n2 === MISSING ? 0 : n2,
			s2,
			t,
			parent: thing ? ref.workspace : ref.parent,
			kind: row.kind,
			name: row.name,
			touchedAt: row.touchedAt,
			attention: row.attention as Attention,
			// A summary in its shape is the stored JSON (or its kind's migration of it), checked at its write.
			summary: this.summaryOf(row) as SelectionRow["summary"],
			marks,
		};
	}

	/**
	 * The row a children list shows for `line` (a children view holds lines only), with whether it holds no workspaces
	 * by the catalog now (a catalog change builds every view again: `Views.redeclared`): present, with its facts, its own
	 * access and every mark its viewer has on it, where its viewer sees it; else inert (it leads toward their presence),
	 * with no fact.
	 */
	projectChild(line: WorkspaceLine): ChildRow {
		const { workspace, kind, name } = line;
		const leaf = !this.#w.holdsWorkspaces(kind);
		if (!this.#w.seesLine(this.state, line)) return { workspace, kind, name, leaf, presence: INERT };
		return {
			workspace,
			kind,
			name,
			leaf,
			presence: {
				kind: "present",
				touchedAt: line.touchedAt,
				attention: line.attention as Attention,
				// A summary in its shape is the stored JSON (or its kind's migration of it), checked at its write.
				summary: this.summaryOf(line) as RowSummary,
				access: this.#w.ownAccess(this.state, line),
				marks: this.#marksOn(workspace),
			},
		};
	}

	/**
	 * Every mark its viewer has stored on row `id`, by name: only the stored ones (a mark at its fallback is no mark the
	 * viewer has, and travels nowhere; conditions and sorts read the fallback through `#mark`).
	 */
	#marksOn(id: ThingOrWorkspaceId): Record<string, MarkValue> {
		const marks: Record<string, MarkValue> = {};
		for (const name of this.resolved.marks.keys()) {
			const stored = this.state.marks.get(name)?.get(id);
			if (stored !== undefined) marks[name] = stored;
		}
		return marks;
	}
}

/** An inert child's presence: one value. */
const INERT: ChildRow["presence"] = { kind: "inert" };

const SUMMARY = "summary.";
const SEPARATOR_CODE = PATH_SEPARATOR.charCodeAt(0);

/**
 * The texts `a`, `b`, `c` joined by `PATH_SEPARATOR`, an empty one left out with its separator, as `compareJoined` reads
 * them (the root has no name; a name of marks alone folds to none).
 */
export function join(a: string, b: string, c: string): string {
	let joined = a;
	if (b !== "") joined = joined === "" ? b : `${joined}${PATH_SEPARATOR}${b}`;
	if (c !== "") joined = joined === "" ? c : `${joined}${PATH_SEPARATOR}${c}`;
	return joined;
}

/**
 * The texts `a`, `b`, `c`, `d` joined by `PATH_SEPARATOR` (an empty one left out with its separator) against `other`,
 * code unit by code unit as comparing the joined text would, without building it.
 */
export function compareJoined(a: string, b: string, c: string, d: string, other: string): number {
	let at = 0;
	let first = true;
	for (let part = 0; part < 4; part++) {
		const text = part === 0 ? a : part === 1 ? b : part === 2 ? c : d;
		if (text === "") continue;
		if (!first) {
			if (at === other.length) return 1;
			const order = SEPARATOR_CODE - other.charCodeAt(at++);
			if (order !== 0) return order;
		}
		first = false;
		for (let i = 0; i < text.length; i++, at++) {
			if (at === other.length) return 1;
			const order = text.charCodeAt(i) - other.charCodeAt(at);
			if (order !== 0) return order;
		}
	}
	return at === other.length ? 0 : -1;
}

function compareText(a: string, b: string): number {
	return a === b ? 0 : a < b ? -1 : 1;
}

/** The folded text fields of each summary object (`foldedField`). */
const FOLDED = new WeakMap<Summary, Map<string, string>>();

/**
 * Text field `field` of summary `summary` folded as names are (`""`: not a text), made once per summary object (a
 * record's, or its migration's, collected with it) so comparisons allocate nothing.
 */
function foldedField(summary: Summary, field: string): string {
	let fields = FOLDED.get(summary);
	if (fields === undefined) {
		fields = new Map();
		FOLDED.set(summary, fields);
	}
	let folded = fields.get(field);
	if (folded === undefined) {
		const value = summary[field];
		folded = typeof value === "string" ? foldName(value) : "";
		fields.set(field, folded);
	}
	return folded;
}

/** Key `a` against key `b` (ids, code unit by code unit: what a kept end compares). */
function compareIds(a: ThingOrWorkspaceId, b: ThingOrWorkspaceId): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

/** Ascending by group, the numbers, the text, then the key. */
function compareDecorated(a: Decorated, b: Decorated): number {
	if (a.g !== b.g) return a.g < b.g ? -1 : 1;
	if (a.n1 !== b.n1) return a.n1 < b.n1 ? -1 : 1;
	if (a.s1 !== b.s1) return a.s1 < b.s1 ? -1 : 1;
	if (a.n2 !== b.n2) return a.n2 < b.n2 ? -1 : 1;
	if (a.s2 !== b.s2) return a.s2 < b.s2 ? -1 : 1;
	if (a.t !== b.t) return a.t < b.t ? -1 : 1;
	return compareIds(a.id, b.id);
}

/** Whether `before` and `after` hold the same records, in order. */
function sameRefs(before: readonly Ref[], after: readonly Ref[]): boolean {
	return before.length === after.length && before.every((ref, at) => ref === after[at]);
}

/** Whether two records are one row of a view (a line by its id, a place by its thing). */
function sameRow(a: Ref, b: Ref): boolean {
	if (isThing(a)) return isThing(b) && a.thing === b.thing;
	return !isThing(b) && a.workspace === b.workspace;
}

function isText(sort: Sort): sort is TextSort {
	return sort.by === "name" || sort.by === "kind" || sort.by === "where";
}

function isWindow(condition: Condition): condition is Window {
	return condition.op === "within";
}

/** Whether a field's `value` is inside `window` at `now`: after `now - ms`. */
function inWindow(value: number, window: Window, now: EpochMs): boolean {
	return value + window.ms > now;
}

/** A candidate's key (its touch's, among a view's times, `WorldReads.expire`): a line's id or a thing's, its row's. */
export function candidateKey(candidate: Candidate): SelectionRowKey {
	return candidate.table === "line" ? candidate.workspace : candidate.thing;
}

/** The conditions of `where`. */
export function conditionsOf(where: Where | undefined): readonly Condition[] {
	if (where === undefined) return [];
	return where.op === "or" || where.op === "and" ? where.conditions : [where];
}
