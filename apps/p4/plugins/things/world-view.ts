// One open view of the World (target §14, "Views"; as the World page proved it): its rows are the cached records
// themselves, held by reference in one sorted array (8 bytes a slot): a workspace's line, or a link (a thing at one of
// its links). Its order is computed from the record (a link's: from its thing's), its summary (read in its kind's
// summary in use) and its viewer's marks, never stored; what a page shows is made only for the rows a window holds
// (`project`).
//
// Built on open: its candidates (a plan over the cache's indexes when `where` gives one, else every candidate under its
// scope), admitted for its viewer by the World's rules (a line: the owner, or counted there; a link: an owner viewer
// whose route there keeps a tick), kept by `where`, sorted once. After a commit the World touches the candidates a
// change can concern, or marks the view stale (built again at the end of that commit's `apply`).
//
// A settle applies the touched rows one of two ways, by the cost of each. One by one: each found where it was by a
// binary search with the order it had before the commit (the commit's rows and marks before, `Befores`), then the same
// order takes the new record in its slot, any other goes out and in again by a binary search: about log2(n) comparisons
// for each of the k touched rows of a view of n. One pass: every held row tested once against the touched keys (a Map
// read, about a comparison's cost), the touched ones dropped and evaluated again, and the kept ones merged back (one
// comparison a held row): about n. So a settle takes the pass when k * log2(n) > n (a mass removal: an archive, a group
// taken out), else one by one.
//
// A comparison allocates nothing: the row being placed or found has its order computed once (`Decorated`); the row it
// is compared with is read field by field as far as the comparison needs, its records through reused keys, its viewer's
// marks from the viewer's own map (`ViewerState.marks`), the place names compared in parts. A text sort by name or
// place compares the folded names the records keep (`sort`), so "apple" comes before "Zebra".

import type { Caches, LinkLine, ThingLine, WorkspaceLine } from "./caches.ts";
import type { Attention } from "./contract.ts";
import type { Mark, MarkValue } from "./marks.ts";
import type { Summary } from "./summaries.ts";
import type { SummaryDeclaration } from "./summary.ts";
import type { Condition, Sort, ViewRow, ViewSpec, Where } from "./world-view-spec.ts";

/** A row a view holds: a workspace's line, or a link (its thing at that workspace). */
export type Ref = WorkspaceLine | LinkLine;

/** A candidate row: a workspace's line, or a thing at one of its links. */
export type Candidate =
	| { readonly table: "line"; readonly id: string }
	| { readonly table: "link"; readonly thing: string; readonly at: string };

/**
 * A viewer as the views keep it while one of its views is open: its key (its party key: `person/<id>`, `group/<id>`),
 * its spec form, whether it is the owner, the party keys presence is read for, and its marks the open views read (by
 * mark, by row: what a comparison reads instead of the cache).
 */
export type ViewerState = {
	readonly key: string;
	readonly viewer: ViewSpec["viewer"];
	owner: boolean;
	parties: readonly string[];
	readonly marks: Map<string, Map<string, MarkValue>>;
};

/** What a view reads of the World besides its caches. */
export type WorldReads = {
	readonly c: Caches;
	/** Whether `state` sees line `line` (the owner, or counted there). */
	seesLine(state: ViewerState, line: WorkspaceLine): boolean;
	/** Whether owner `state` sees thing `row` at its link in `workspace` (a route there keeps a tick). */
	ownerSeesLink(state: ViewerState, row: ThingLine, workspace: string): boolean;
	/**
	 * The folded names (`sort`) from below the root down to `workspace`, joined by `PATH_SEPARATOR` (memoized for
	 * containers).
	 */
	pathNames(workspace: string): string;
	/** The memoized names of `workspace` (a container's), else `undefined`. */
	knownNames(workspace: string): string | undefined;
	/** Kind `kind`'s summary in use (a thing kind's or a workspace kind's). */
	summaryIn(kind: string): SummaryDeclaration | undefined;
	/** `row`'s summary in the shape of its kind's summary in use (`summaries.ts`), or none. */
	summaryOf(row: WorkspaceLine | ThingLine): Summary | null;
	/** Whether workspace kind `kind` is a leaf (it holds no workspaces: a session). */
	isLeaf(kind: string): boolean;
};

/** What a view selects, resolved at open: the workspace kinds and thing kinds, and the marks it reads by name. */
export type Resolved = {
	readonly lineKinds: ReadonlySet<string>;
	readonly thingKinds: ReadonlySet<string>;
	readonly marks: ReadonlyMap<string, Mark>;
};

/**
 * The rows and marks one commit changed, as they were before it (`undefined`: absent): what a settle finds the rows it
 * holds by, since their order was computed from these.
 */
export type Befores = {
	readonly lines: ReadonlyMap<string, WorkspaceLine | undefined>;
	/** By thing, then workspace. */
	readonly links: ReadonlyMap<string, ReadonlyMap<string, LinkLine | undefined>>;
	readonly things: ReadonlyMap<string, ThingLine | undefined>;
	/** By person, then mark, then row. */
	readonly marks: ReadonlyMap<string, ReadonlyMap<string, ReadonlyMap<string, MarkValue | undefined>>>;
};

/** What a spec that no longer resolves selects: nothing. */
const NOTHING: Resolved = { lineKinds: new Set(), thingKinds: new Set(), marks: new Map() };

/** No changes: the befores outside a commit's `apply`. */
export const NO_BEFORES: Befores = { lines: new Map(), links: new Map(), things: new Map(), marks: new Map() };

/** What joins the names of a place's path: below every character a name holds. */
export const PATH_SEPARATOR = "\u0001";

/** A link's id as a page shows it (`<thing>@<workspace>`). */
export function linkKey(thing: string, workspace: string): string {
	return `${thing}@${workspace}`;
}

/**
 * Whether `ref` is a link: a view holds two cached tables' records, told apart by the column only links have (the
 * tables' stored row shapes: a version of either that changed it would change this).
 */
export function isLink(ref: Ref): ref is LinkLine {
	return "of" in ref;
}

/** Where a view's observers look again after a change: from this place on (`undefined`: nothing changed). */
export type Changed = number | undefined;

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
	readonly n2: number;
	readonly t: string;
	/** The key: a line's id or a link's thing, then its workspace (`""` for a line). */
	readonly id: string;
	readonly second: string;
};

/** A number sort key, resolved once: a fact, a summary's field or a mark, and its direction. */
type NumberKey =
	| { readonly kind: "fact"; readonly field: "touchedAt" | "madeAt"; readonly desc: boolean }
	| { readonly kind: "summary"; readonly field: string; readonly desc: boolean }
	| { readonly kind: "mark"; readonly name: string; readonly desc: boolean };

/** A text sort key. */
type TextSort = Extract<Sort, { readonly by: "name" | "kind" | "where" }>;

/** One view, for one spec. */
export class View {
	readonly id: string;
	readonly spec: ViewSpec;
	readonly state: ViewerState;
	resolved: Resolved;
	/** The row fields its where, sort and group read (a change of another field leaves its order alike). */
	readonly reads: ReadonlySet<string>;
	readonly counts: ViewCounts = { decorated: 0, compared: 0, sorted: 0, evaluated: 0, passes: 0 };
	/** Whether its spec no longer resolves (a mark or a summary field no longer declared): it holds nothing. */
	#unresolved = false;
	/** The sorts' comparator, counted (one function for its life: a sort allocates no comparator). */
	readonly #sortOrder = (a: Decorated, b: Decorated): number => {
		this.counts.sorted++;
		return compareDecorated(a, b);
	};
	readonly #w: WorldReads;
	readonly #numbers: readonly NumberKey[];
	readonly #text: TextSort | undefined;
	since: number;
	keep: ReadonlySet<string>;
	/** Its rows, in its order: the cached records themselves. */
	rows: Ref[] = [];
	/** Told the first place that changed after each settle or rebuild. */
	readonly observers = new Set<(changed: number) => void>();
	/** The touched lines by id, the touched links by thing and workspace. */
	readonly #lines = new Map<string, Touch>();
	readonly #links = new Map<string, Map<string, Touch>>();
	#touched = 0;
	/** While a settle looks rows up where they were: the commit's rows, and its viewer's marks before. */
	#old: Befores | undefined;
	#oldMarks: ReadonlyMap<string, ReadonlyMap<string, MarkValue | undefined>> | undefined;
	/** The keys its comparisons read records by, reused (a cached table's `get` reads its key and keeps nothing). */
	readonly #thingKey = { thing: "" };
	readonly #lineKey = { workspace: "" };

	constructor(id: string, spec: ViewSpec, resolved: Resolved, state: ViewerState, world: WorldReads) {
		this.id = id;
		this.spec = spec;
		this.resolved = resolved;
		this.state = state;
		this.#w = world;
		this.since = spec.since ?? 0;
		this.keep = new Set(spec.keep ?? []);
		this.#numbers = spec.sort.flatMap((sort): NumberKey[] => {
			const desc = sort.dir === "desc";
			if (sort.by === "mark") return [{ kind: "mark", name: sort.mark, desc }];
			if (sort.by === "summary") return [{ kind: "summary", field: sort.field, desc }];
			if (sort.by === "touchedAt" || sort.by === "madeAt") return [{ kind: "fact", field: sort.by, desc }];
			return [];
		});
		this.#text = spec.sort.find(isText);
		const reads = new Set<string>(["name", "kind"]);
		for (const condition of conditionsOf(spec.where)) {
			if (condition.op === "since" || condition.op === "before") reads.add(condition.field);
			if (condition.op === "attention") reads.add("attention");
		}
		for (const sort of spec.sort) {
			if (sort.by === "summary") reads.add(`${SUMMARY}${sort.field}`);
			else if (sort.by !== "mark") reads.add(sort.by);
		}
		if (spec.group === "where") reads.add("where");
		this.reads = reads;
	}

	/** Whether it selects rows of workspace kind (`line`) or thing kind (`link`) `kind`. */
	selects(table: Candidate["table"], kind: string): boolean {
		return (table === "line" ? this.resolved.lineKinds : this.resolved.thingKinds).has(kind);
	}

	/** Whether it reads the viewer's mark `name`. */
	readsMark(name: string): boolean {
		return this.resolved.marks.has(name);
	}

	/** Its spec resolved again (`undefined`: it no longer resolves, and holds nothing); built again by the World. */
	redeclare(resolved: Resolved | undefined): void {
		this.#unresolved = resolved === undefined;
		this.resolved = resolved ?? NOTHING;
	}

	/** Builds its rows from scratch (on open, and when stale): its candidates evaluated, sorted once. */
	build(): Changed {
		this.#clearTouches();
		const decorated: Decorated[] = [];
		if (!this.#unresolved) {
			for (const candidate of this.candidates()) {
				const ref = this.#evaluate(candidate);
				if (ref !== undefined) decorated.push(this.#decorate(ref));
			}
		}
		decorated.sort(this.#sortOrder);
		const before = this.rows;
		const after = decorated.map(({ ref }) => ref);
		this.rows = after;
		return firstDifference(before, after);
	}

	/** Its candidates: a plan over the cache's indexes when `where` gives one, else every candidate under its scope. */
	*candidates(): Generator<Candidate> {
		const { c } = this.#w;
		const scope = c.workspaces.get({ workspace: this.spec.under });
		if (scope === undefined) return;
		const planned = this.#plan(scope);
		if (planned !== undefined) {
			for (const id of planned) yield { table: "line", id };
			return;
		}
		yield* this.#candidatesUnder(scope, scope);
	}

	/**
	 * The plan of a `here` view of lines whose `where` is an `or` of plannable conditions: `since` on `touchedAt` walks
	 * the scope's lines newest first down to `since` (ordered index `recent`), `attention` reads index `attentive`, the
	 * viewer's marks its own map, `kept` the screen's ids; the ids, each once. `undefined`: no plan.
	 */
	#plan(scope: WorkspaceLine): Set<string> | undefined {
		const where = this.spec.where;
		if (this.spec.depth !== "here" || this.resolved.thingKinds.size > 0 || where === undefined) return undefined;
		// An `and` plans through any one of its conditions (the row is evaluated against all of them anyway).
		if (where.op === "and") {
			for (const condition of where.of) {
				const ids = new Set<string>();
				if (this.#planOf(condition, scope, ids)) return ids;
			}
			return undefined;
		}
		const ids = new Set<string>();
		for (const condition of where.op === "or" ? where.of : [where]) {
			if (!this.#planOf(condition, scope, ids)) return undefined;
		}
		return ids;
	}

	#planOf(condition: Condition, scope: WorkspaceLine, ids: Set<string>): boolean {
		const { c } = this.#w;
		const under = scope.workspace;
		const markedHere = (mark: string) => {
			for (const row of this.state.marks.get(mark)?.keys() ?? []) {
				if (c.workspaces.get({ workspace: row })?.parent === under) ids.add(row);
			}
		};
		switch (condition.op) {
			case "since": {
				if (condition.field !== "touchedAt") return false;
				for (const row of c.workspaces.ordered("recent").rows(under)) {
					if (row.touchedAt <= this.since) break;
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
			case "kept":
				for (const id of this.keep) if (c.workspaces.get({ workspace: id })?.parent === under) ids.add(id);
				return true;
		}
	}

	/** The candidates at or under line `line` (inside its scope `scope`) that its scope holds. */
	*#candidatesUnder(line: WorkspaceLine, scope: WorkspaceLine): Generator<Candidate> {
		const { c } = this.#w;
		const here = this.spec.depth === "here";
		for (const kind of this.resolved.lineKinds) {
			const rows = here
				? c.workspaces.index("childrenOf").get(scope.workspace, kind).values()
				: c.workspaces.index("underOf").get(line.pathText, kind).values();
			for (const row of rows) if (row.workspace !== scope.workspace) yield { table: "line", id: row.workspace };
		}
		if (this.resolved.thingKinds.size === 0) return;
		const places = here ? [scope] : c.workspaces.index("under").get(line.pathText).values();
		for (const place of places) {
			if (this.spec.depth === "below" && this.#w.isLeaf(place.kind)) continue;
			for (const link of c.links.index("here").get(place.workspace).values()) {
				if (this.resolved.thingKinds.has(link.of)) yield { table: "link", thing: link.thing, at: place.workspace };
			}
		}
	}

	/**
	 * The candidates a change at line `line` (inside its scope, not its scope itself) can reach: the line and, for a
	 * deep view, every candidate under it.
	 */
	*candidatesAt(line: WorkspaceLine): Generator<Candidate> {
		yield { table: "line", id: line.workspace };
		if (this.spec.depth === "here") return;
		const scope = this.#w.c.workspaces.get({ workspace: this.spec.under });
		if (scope !== undefined) yield* this.#candidatesUnder(line, scope);
	}

	/**
	 * Touches `candidate`: evaluated again at the next settle, or (`swap`: no field it reads changed) its new record
	 * only takes the old one's slot; a touch to evaluate wins over a swap.
	 */
	touch(candidate: Candidate, swap: boolean): void {
		const touch: Touch = { candidate, swap };
		if (candidate.table === "line") {
			const known = this.#lines.get(candidate.id);
			if (known === undefined) this.#touched++;
			else if (swap || !known.swap) return;
			this.#lines.set(candidate.id, touch);
			return;
		}
		let at = this.#links.get(candidate.thing);
		if (at === undefined) {
			at = new Map();
			this.#links.set(candidate.thing, at);
		}
		const known = at.get(candidate.at);
		if (known === undefined) this.#touched++;
		else if (swap || !known.swap) return;
		at.set(candidate.at, touch);
	}

	/** Moves `since` on: a later one only drops rows (each checked again), an earlier one builds again. */
	setSince(since: number): Changed {
		const earlier = since < this.since;
		this.since = since;
		if (earlier) return this.build();
		for (const ref of this.rows) this.touch(candidateOf(ref), false);
		return this.settle(NO_BEFORES);
	}

	/**
	 * Replaces `keep`: only the ids whose membership changed (in one set and not the other) are checked again, a line,
	 * or a thing at each of its links. Costs the comparison of the two sets, O(|keep| before and after), plus the
	 * candidates the changed ids reach, then settling them as any changed rows.
	 */
	setKeep(keep: readonly string[]): Changed {
		const before = this.keep;
		const after = new Set(keep);
		this.keep = after;
		const changed = (id: string) => {
			this.touch({ table: "line", id }, false);
			for (const link of this.#w.c.links.index("byThing").get(id).values()) {
				this.touch({ table: "link", thing: id, at: link.workspace }, false);
			}
		};
		for (const id of before) if (!after.has(id)) changed(id);
		for (const id of after) if (!before.has(id)) changed(id);
		return this.settle(NO_BEFORES);
	}

	/**
	 * Applies what was touched, one by one or in one pass (the file's head); answers the first place that changed.
	 * `befores`: the commit's rows and marks before it.
	 */
	settle(befores: Befores): Changed {
		const k = this.#touched;
		if (k === 0) return undefined;
		// The view's size after the settle at most: an empty view filled by many rows is one sorted batch too.
		const n = this.rows.length + k;
		if (k * Math.log2(n + 1) > n) return this.#pass();
		return this.#oneByOne(befores);
	}

	/** Each touched row found where it was (by its order before), evaluated now, and moved only if its order changed. */
	#oneByOne(befores: Befores): Changed {
		const touches = this.#takeTouches();
		const rows = this.rows;
		const out: number[] = [];
		const inserts: Ref[] = [];
		let first = Number.MAX_SAFE_INTEGER;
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
				first = Math.min(first, at);
				return;
			}
			if (at >= 0) {
				out.push(at);
				first = Math.min(first, at);
			}
			if (next !== undefined) inserts.push(next);
		});
		out.sort((a, b) => b - a);
		for (const at of out) rows.splice(at, 1);
		for (const ref of inserts) {
			const at = this.#place(rows, this.#decorate(ref));
			rows.splice(at, 0, ref);
			first = Math.min(first, at);
		}
		return first === Number.MAX_SAFE_INTEGER ? undefined : first;
	}

	/**
	 * One pass: every held row tested against the touched keys (a swap takes its new record, any other touched row is
	 * dropped), the dropped and the new ones evaluated, sorted, and merged back.
	 */
	#pass(): Changed {
		this.counts.passes++;
		const lines = this.#lines;
		const links = this.#links;
		const kept: Ref[] = [];
		// The first touched row held: what it shows may have changed though its record is the same (a link whose thing
		// changed, a mark behind it).
		let first = Number.MAX_SAFE_INTEGER;
		this.rows.forEach((ref, at) => {
			const touch = isLink(ref) ? links.get(ref.thing)?.get(ref.workspace) : lines.get(ref.workspace);
			if (touch === undefined) kept.push(ref);
			else {
				if (!touch.swap) first = Math.min(first, at);
				if (touch.swap) kept.push(this.#refOf(touch.candidate) ?? ref);
			}
		});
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
		const changed = firstDifference(before, merged);
		const at = Math.min(first, changed ?? Number.MAX_SAFE_INTEGER);
		return at === Number.MAX_SAFE_INTEGER ? undefined : at;
	}

	/** The touches, taken (each once), cleared. */
	#takeTouches(): Touch[] {
		const touches = [...this.#lines.values()];
		for (const at of this.#links.values()) touches.push(...at.values());
		this.#clearTouches();
		return touches;
	}

	#clearTouches(): void {
		this.#lines.clear();
		this.#links.clear();
		this.#touched = 0;
	}

	/** The record a candidate was before the commit: its line or link before (`befores`), else now. */
	#oldRef(candidate: Candidate, befores: Befores): Ref | undefined {
		if (candidate.table === "line") {
			return befores.lines.has(candidate.id) ? befores.lines.get(candidate.id) : this.#refOf(candidate);
		}
		const before = befores.links.get(candidate.thing);
		return before?.has(candidate.at) === true ? before.get(candidate.at) : this.#refOf(candidate);
	}

	/** The record of `candidate` now. */
	#refOf(candidate: Candidate): Ref | undefined {
		const { c } = this.#w;
		return candidate.table === "line"
			? c.workspaces.get({ workspace: candidate.id })
			: c.links.get({ workspace: candidate.at, thing: candidate.thing });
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
		const link = isLink(ref);
		const id = link ? ref.thing : ref.workspace;
		const row = this.#rowOf(ref);
		if (row === undefined) return compareKey(id, link ? ref.workspace : "", d);
		const at = link ? ref.workspace : ref.parent;
		if (this.spec.group !== undefined) {
			const order = this.spec.group === "kind" ? compareText(row.kind, d.g) : this.#comparePlace(at, "", d.g);
			if (order !== 0) return order;
		}
		for (let i = 0; i < this.#numbers.length; i++) {
			const n = this.#value(this.#numbers[i]!, id, row);
			const other = i === 0 ? d.n1 : d.n2;
			if (n !== other) return n < other ? -1 : 1;
		}
		if (this.#text !== undefined) {
			const order = this.#compareText(this.#text, ref, at, row, d.t);
			if (order !== 0) return order;
		}
		return compareKey(id, link ? ref.workspace : "", d);
	}

	/** Text sort `sort` of row `ref` (at `at`, its fields `row`) against `other`, building no text. */
	#compareText(sort: TextSort, ref: Ref, at: string, row: WorkspaceLine | ThingLine, other: string): number {
		switch (sort.by) {
			case "name":
				return compareText(row.sort, other);
			case "kind":
				return compareText(row.kind, other);
			case "where":
				// The names down to the row, the row's own last (a line's from its own record).
				if (isLink(ref)) return this.#comparePlace(at, row.sort, other);
				return ref.parent === "" ? compareText("", other) : this.#comparePlace(ref.parent, ref.sort, other);
		}
	}

	/**
	 * The names down to workspace `workspace`, then `tail` (`""`: none), against `other`: a container's names are kept,
	 * a leaf's are its parent's and its own name (its line before, inside a lookup), compared in parts.
	 */
	#comparePlace(workspace: string, tail: string, other: string): number {
		const known = this.#w.knownNames(workspace);
		if (known !== undefined) return compareJoined(known, tail, "", other);
		const line = this.#lineOf(workspace);
		if (line === undefined || line.parent === "") return compareJoined("", tail, "", other);
		return compareJoined(this.#w.pathNames(line.parent), line.sort, tail, other);
	}

	/** The names down to workspace `workspace` (see `#comparePlace`), built: a decorated row's. */
	#placeNames(workspace: string): string {
		const known = this.#w.knownNames(workspace);
		if (known !== undefined) return known;
		const line = this.#lineOf(workspace);
		return line === undefined || line.parent === "" ? "" : join(this.#w.pathNames(line.parent), line.sort);
	}

	/** Workspace `workspace`'s line: before the commit inside a lookup, else now. */
	#lineOf(workspace: string): WorkspaceLine | undefined {
		if (this.#old?.lines.has(workspace)) return this.#old.lines.get(workspace);
		this.#lineKey.workspace = workspace;
		return this.#w.c.workspaces.get(this.#lineKey);
	}

	/** `ref` with its order computed once (from its record, its thing's, its viewer's marks; before, inside a lookup). */
	#decorate(ref: Ref): Decorated {
		this.counts.decorated++;
		const link = isLink(ref);
		const id = link ? ref.thing : ref.workspace;
		const second = link ? ref.workspace : "";
		const row = this.#rowOf(ref);
		if (row === undefined) return { ref, g: "", n1: 0, n2: 0, t: "", id, second };
		const at = link ? ref.workspace : ref.parent;
		const n1 = this.#numbers[0];
		const n2 = this.#numbers[1];
		return {
			ref,
			g: this.spec.group === undefined ? "" : this.spec.group === "kind" ? row.kind : this.#placeNames(at),
			n1: n1 === undefined ? 0 : this.#value(n1, id, row),
			n2: n2 === undefined ? 0 : this.#value(n2, id, row),
			t: this.#text === undefined ? "" : this.#textOf(this.#text, ref, at, row),
			id,
			second,
		};
	}

	/** A number sort key's value (a descending one negated; missing: last either way). */
	#value(key: NumberKey, id: string, row: WorkspaceLine | ThingLine): number {
		const n = this.#number(key, id, row);
		return n === MISSING ? MISSING : key.desc ? -n : n;
	}

	/** The record whose fields `ref` shows: the line itself, a link's thing (before, inside a lookup). */
	#rowOf(ref: Ref): WorkspaceLine | ThingLine | undefined {
		if (!isLink(ref)) return ref;
		if (this.#old?.things.has(ref.thing)) return this.#old.things.get(ref.thing);
		this.#thingKey.thing = ref.thing;
		return this.#w.c.things.get(this.#thingKey);
	}

	/** Its row for `candidate` now: the record, or `undefined` (gone, out of scope, not seen, filtered out). */
	#evaluate(candidate: Candidate): Ref | undefined {
		this.counts.evaluated++;
		const { c } = this.#w;
		if (candidate.table === "line") {
			const line = c.workspaces.get({ workspace: candidate.id });
			if (line === undefined || !this.resolved.lineKinds.has(line.kind) || !this.#inScopeLine(line))
				return undefined;
			if (!this.#w.seesLine(this.state, line)) return undefined;
			return this.#kept(candidate.id, line) ? line : undefined;
		}
		const row = c.things.get({ thing: candidate.thing });
		if (row === undefined || !this.resolved.thingKinds.has(row.kind)) return undefined;
		const link = c.links.get({ workspace: candidate.at, thing: candidate.thing });
		const place = c.workspaces.get({ workspace: candidate.at });
		if (link === undefined || place === undefined || !this.#inScopeLink(place)) return undefined;
		if (!this.#w.ownerSeesLink(this.state, row, candidate.at)) return undefined;
		return this.#kept(candidate.thing, row) ? link : undefined;
	}

	#inScopeLine(line: WorkspaceLine): boolean {
		if (this.spec.depth === "here") return line.parent === this.spec.under;
		if (line.workspace === this.spec.under) return false;
		const scope = this.#w.c.workspaces.get({ workspace: this.spec.under });
		return scope !== undefined && line.pathText.startsWith(scope.pathText);
	}

	#inScopeLink(place: WorkspaceLine): boolean {
		if (this.spec.depth === "here") return place.workspace === this.spec.under;
		if (this.spec.depth === "below" && this.#w.isLeaf(place.kind)) return false;
		const scope = this.#w.c.workspaces.get({ workspace: this.spec.under });
		return scope !== undefined && place.pathText.startsWith(scope.pathText);
	}

	/** Whether `where` keeps the row `id` (a line's id, a link's thing), record `row`. */
	#kept(id: string, row: WorkspaceLine | ThingLine): boolean {
		const where = this.spec.where;
		if (where === undefined) return true;
		switch (where.op) {
			case "or":
				return where.of.some((each) => this.#test(each, id, row));
			case "and":
				return where.of.every((each) => this.#test(each, id, row));
			default:
				return this.#test(where, id, row);
		}
	}

	#test(condition: Condition, id: string, row: WorkspaceLine | ThingLine): boolean {
		switch (condition.op) {
			case "since": {
				const value = this.#field(condition.field, row);
				return value !== undefined && value > this.since;
			}
			case "attention":
				return condition.values.includes(row.attention as Attention);
			case "mine":
				return this.#mark(condition.mark, id) === condition.value;
			case "before":
				return this.#before(condition.mark, condition.field, id, row);
			case "kept":
				return this.keep.has(id);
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
	#mark(name: string, row: string): MarkValue {
		const fallback = this.resolved.marks.get(name)!.fallback;
		const before = this.#oldMarks?.get(name);
		if (before?.has(row) === true) return before.get(row) ?? fallback;
		return this.state.marks.get(name)?.get(row) ?? fallback;
	}

	/** Whether its viewer's (number) mark `name` on the row is before the row's `field` (at its fallback: no). */
	#before(name: string, field: string, id: string, row: WorkspaceLine | ThingLine): boolean {
		const stored = this.#mark(name, id);
		const value = this.#field(field, row);
		return typeof stored === "number" && value !== undefined && stored !== this.resolved.marks.get(name)!.fallback
			? stored < value
			: false;
	}

	/** A number key's value for row `id` (record `row`), read in place (no text built). */
	#number(key: NumberKey, id: string, row: WorkspaceLine | ThingLine): number {
		switch (key.kind) {
			case "mark": {
				const value = this.#mark(key.name, id);
				return typeof value === "boolean" ? (value ? 1 : 0) : typeof value === "number" ? value : MISSING;
			}
			case "fact":
				return row[key.field];
			case "summary": {
				const value = this.summaryOf(row)?.[key.field];
				return typeof value === "number" ? value : MISSING;
			}
		}
	}

	#textOf(sort: TextSort, ref: Ref, at: string, row: WorkspaceLine | ThingLine): string {
		switch (sort.by) {
			case "name":
				return row.sort;
			case "kind":
				return row.kind;
			case "where":
				// The names down to the row, the row's own last (a line's from its own record).
				if (isLink(ref)) return join(this.#placeNames(at), row.sort);
				return ref.parent === "" ? "" : join(this.#placeNames(ref.parent), ref.sort);
		}
	}

	/** The row a page shows for `ref` (a window's rows only): id, place, kind, name, facts, summary, marks it reads. */
	project(ref: Ref): ViewRow {
		const link = isLink(ref);
		const row = this.#rowOf(ref)!;
		const id = link ? ref.thing : ref.workspace;
		const marks: Record<string, MarkValue> = {};
		for (const name of this.resolved.marks.keys()) marks[name] = this.#mark(name, id);
		return {
			id: link ? linkKey(ref.thing, ref.workspace) : ref.workspace,
			at: link ? ref.workspace : ref.parent,
			kind: row.kind,
			name: row.name,
			touchedAt: row.touchedAt,
			attention: row.attention as Attention,
			summary: this.summaryOf(row) as Record<string, unknown> | null,
			marks,
		};
	}
}

const SUMMARY = "summary.";
const SEPARATOR_CODE = PATH_SEPARATOR.charCodeAt(0);

/** `head` and `tail` joined by `PATH_SEPARATOR` (`head` empty: `tail`). */
export function join(head: string, tail: string): string {
	return head === "" ? tail : `${head}${PATH_SEPARATOR}${tail}`;
}

/**
 * The texts `a`, `b`, `c` joined by `PATH_SEPARATOR` (an empty one left out with its separator) against `other`, code
 * unit by code unit as comparing the joined text would, without building it.
 */
export function compareJoined(a: string, b: string, c: string, other: string): number {
	let at = 0;
	let first = true;
	for (let part = 0; part < 3; part++) {
		const text = part === 0 ? a : part === 1 ? b : c;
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

/** The key's order: a line's id or a link's thing, then its workspace. */
function compareKey(id: string, second: string, d: Decorated): number {
	if (id !== d.id) return id < d.id ? -1 : 1;
	return compareText(second, d.second);
}

/** Ascending by group, the numbers, the text, then the key. */
function compareDecorated(a: Decorated, b: Decorated): number {
	if (a.g !== b.g) return a.g < b.g ? -1 : 1;
	if (a.n1 !== b.n1) return a.n1 < b.n1 ? -1 : 1;
	if (a.n2 !== b.n2) return a.n2 < b.n2 ? -1 : 1;
	if (a.t !== b.t) return a.t < b.t ? -1 : 1;
	if (a.id !== b.id) return a.id < b.id ? -1 : 1;
	return compareText(a.second, b.second);
}

/** The first place `after` differs from `before` (`undefined`: they hold the same records). */
function firstDifference(before: readonly Ref[], after: readonly Ref[]): Changed {
	let first = 0;
	while (first < before.length && first < after.length && before[first] === after[first]) first++;
	return first === before.length && first === after.length ? undefined : first;
}

/** Whether two records are one row of a view (a line by its id, a link by its thing and workspace). */
function sameRow(a: Ref, b: Ref): boolean {
	if (isLink(a)) return isLink(b) && a.thing === b.thing && a.workspace === b.workspace;
	return !isLink(b) && a.workspace === b.workspace;
}

/** The candidate of a row a view holds. */
function candidateOf(ref: Ref): Candidate {
	return isLink(ref) ? { table: "link", thing: ref.thing, at: ref.workspace } : { table: "line", id: ref.workspace };
}

function isText(sort: Sort): sort is TextSort {
	return sort.by === "name" || sort.by === "kind" || sort.by === "where";
}

/** The conditions of `where`. */
export function conditionsOf(where: Where | undefined): readonly Condition[] {
	if (where === undefined) return [];
	return where.op === "or" || where.op === "and" ? where.of : [where];
}
