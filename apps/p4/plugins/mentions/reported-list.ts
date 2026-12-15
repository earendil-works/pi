// A list of what mention sources report per query (target §18, "Mentions on the page"), as the composer's `@` list and
// the command menu's Go to show it. Each source reports for a query, never returns. The rules:
// - A source lives as React's instance of it does: from the render that first holds its key with its component, while
//   every render holds both. Made anew meanwhile (its group computed again), it is the same source and keeps what it
//   told. Once a render holds another component under its key (a reload's), or the key no more, it is gone for good:
//   what it reported leaves the list at once, and one rendered under its key later starts with nothing.
// - A report for another query than the current one (a late answer) or from a source that is gone is dropped.
// - The list answers a query once every source reported for it, keeping the last list until then.
// - A report of nothing found yet (no item, not done: a search on its way) answers nothing: what its source found
//   before stays, stale, until the source answers. Only its source knows whether a stale item matches what is typed
//   now, so it is shown and never picked.
// - Until an item is found for the query, while a source still searches, the last list's groups stay as they are,
//   stale whole: typing on never shrinks the list to the sources that answer at once, nor to "Searching…".
// - From then on a group shows the items found for the query first, by score, then label (`byRank`), then in the room
//   its limit leaves (a longer one for a group answering a path's step) the stale ones; an item two sources found once
//   (by its key).
// - Groups come in a fixed order (`groupOrder`: people and agents, things here, then each other type in plugin order),
//   and the order shown is kept: a group arriving late for the query, or one that left the list and comes back, joins
//   below the groups showing what was found for it, above those still stale, so it never moves what Enter picks.
// - A group whose sources found nothing for the query and one of which failed is named in `errors` with why, in place
//   of nothing found: the current query's failures only, whatever stays of the last list.
//
// The reducer keeps the sources that live and what each reported; the sources rendered are told to it after each
// commit, in its queue's order with the reports. The list is derived from that and from the list shown last (the order
// kept, the groups that stay) once per render: reports React takes in one batch, or replays around a transition, never
// order it by a list nobody saw, nor bring back what a source that left meanwhile told.

import { useCallback, useLayoutEffect, useMemo, useReducer, useState } from "react";
import { byRank } from "./rank.ts";

/** An item of the list: its key (an item two sources found once), label and score. */
export type ListItem = { readonly key: string; readonly label: string; readonly score: number };

/** What a source reported for a query: its items, whether it is done, a path's step (a longer group), why it failed. */
export type ListReport<I extends ListItem> = {
	readonly query: string;
	readonly items: readonly I[];
	readonly done: boolean;
	readonly step?: boolean | undefined;
	readonly error?: string | undefined;
};

/**
 * A source of the list: its key among the list's sources, and the component its user renders for it (read for its
 * identity alone). The two say which source it is (see the file's head).
 */
export type ListSource = { readonly key: string; readonly component: object };

/** A group of the list: its key, its title (as its user writes it) and its sources. */
export type ListGroup<S extends ListSource, T> = {
	readonly key: string;
	readonly title: T;
	readonly sources: readonly S[];
};

/**
 * A group as the list shows it: the items found for the current query first (`found` of them), then the stale ones,
 * which keep the list's shape until their source answers and are never to be picked.
 */
export type ShownGroup<I extends ListItem, T> = {
	readonly key: string;
	readonly title: T;
	readonly items: readonly I[];
	readonly found: number;
};

/** The list as shown: what its items answer (`asked`), its groups, the groups that failed. */
export type ShownList<Q, I extends ListItem, T> = {
	/**
	 * What the list answers: what is asked now, or, while the last list's groups stay in its place, what that answered.
	 * A list answering another query than the current one is stale whole.
	 */
	readonly asked: Q;
	readonly groups: readonly ShownGroup<I, T>[];
	/** The groups whose sources found nothing for the current query and one of which failed, with why, in order. */
	readonly errors: readonly { readonly key: string; readonly title: T; readonly error: string }[];
};

/** How many items a group shows: a plain one, one answering a path's step. */
export type ListLimits = { readonly group: number; readonly step: number };

/** The list (see the file's head). */
export type ReportedList<S, Q, I extends ListItem, T> = {
	/** The sources to render, every group's. */
	readonly sources: readonly S[];
	/** A source's reporter: the same function for the same source, while it lives. */
	readonly reporterOf: (source: S) => (report: ListReport<I>) => void;
	/**
	 * The list last answered; none before the first. An item of it may be picked only while the list answers the
	 * current query (its `asked`: not before every source reported for it) and the item is one found for it (among its
	 * group's first `found`).
	 */
	readonly shown: ShownList<Q, I, T> | undefined;
	/** Whether every source is done with the current query. */
	readonly done: boolean;
	/** Why a source's search for the current query failed, the first one's: said where nothing was found. */
	readonly error: string | undefined;
	/**
	 * Whether the current query has nothing to show so far: every source reported for it, none found an item, and none
	 * still searching found one before. Also while the last list stays in place of "Searching…": a list that says
	 * neither (the composer's, for a query holding a space) closes on it.
	 */
	readonly empty: boolean;
};

/**
 * The list of `groups`' sources' reports for `asked` (its `query`), `limits` per group. `groups` keeps its identity
 * while the groups are the same (memoize it): another array is read as the sources rendered anew, and one made in
 * every render never settles. `onReport` (a stable function, a `dispatch`) is told every report, late ones too: what
 * exists is named by them all (the composer's text becoming a chip).
 */
export function useReportedList<S extends ListSource, Q extends { readonly query: string }, I extends ListItem, T>(
	asked: Q,
	groups: readonly ListGroup<S, T>[],
	limits: ListLimits,
	onReport?: (report: ListReport<I>) => void,
): ReportedList<S, Q, I, T> {
	const { query } = asked;
	const sources = useMemo(() => groups.flatMap((group) => group.sources), [groups]);
	// Declared here, it reads this render's query and sources (React runs a queued report with the latest reducer).
	const [facts, dispatch] = useReducer(
		(before: Facts<S, I>, action: ListAction<S, I>) => {
			if (action.kind === "sources")
				return before.sources === action.sources ? before : rendering(before, action.sources);
			const { by, report } = action;
			// A source reports while it lives: standing, or rendered now and the facts not told of it yet (it reported
			// in the commit that first held it, before the sources were told). One that left is neither.
			const lives = before.standing.get(by.key) === by || sources.includes(by);
			if (report.query !== query || !lives) return before;
			// Nothing found yet (no item, not done) answers nothing: the source's last answer stays, stale.
			const answer = report.done || report.items.length > 0 ? report : before.reports.get(by)?.answer;
			return { ...before, reports: new Map(before.reports).set(by, { report, answer }) };
		},
		sources,
		firstFacts<S, I>,
	);
	// The sources rendered, told after commit as an update in the list's queue: a report queued before it (a
	// transition's, replayed later) is applied before it and pruned with the source it came from; told before paint,
	// so a source that left is never drawn again.
	useLayoutEffect(() => dispatch({ kind: "sources", sources }), [sources]);
	// The list for the facts, after the one shown for the facts before: kept from render to render, and made anew in
	// the render that finds other facts.
	const [kept, keep] = useState<Kept<S, Q, I, T>>(() => ({ facts, shown: undefined }));
	const current = kept.facts === facts ? kept : { facts, shown: listedAfter(kept, facts, asked, groups, limits) };
	if (current !== kept) keep(current);
	const [reporters] = useState(() => new WeakMap<S, (report: ListReport<I>) => void>());
	const { standing } = facts;
	const reporterOf = useCallback(
		(source: S) => {
			// In the render that first holds a source the facts are not of it yet: it stands for itself already.
			const by = standingFor(standing, source);
			let reporter = reporters.get(by);
			if (reporter === undefined) {
				reporter = (report) => {
					onReport?.(report);
					dispatch({ kind: "report", by, report });
				};
				reporters.set(by, reporter);
			}
			return reporter;
		},
		[reporters, onReport, standing],
	);
	const done = sources.every((source) => {
		const reported = toldBy(facts, source)?.report;
		return reported?.query === query && reported.done;
	});
	const error = sources
		.map((source) => toldBy(facts, source)?.report)
		.find((reported) => reported?.query === query && reported.error !== undefined)?.error;
	const empty = sources.every((source) => {
		const told = toldBy(facts, source);
		return told?.report.query === query && (told.answer === undefined || told.answer.items.length === 0);
	});
	// The same answer while nothing in it changed: a memo or effect keyed on it reruns only for a change.
	const { shown } = current;
	return useMemo(
		() => ({ sources, reporterOf, shown, done, error, empty }),
		[sources, reporterOf, shown, done, error, empty],
	);
}

/**
 * What the list knows of its sources: those rendered (`sources`), each by its key as the object first rendered for it,
 * which stands for it while it lives (`standing`), and what each told last, by that object (`reports`).
 */
type Facts<S, I extends ListItem> = {
	readonly sources: readonly S[];
	readonly standing: ReadonlyMap<string, S>;
	readonly reports: ReadonlyMap<S, Told<I>>;
};

/**
 * What a source told last: its last report, and its last answer (a report with items, or done): that same report, or
 * an earlier one (stale) while the last one says nothing found yet; none before its first.
 */
type Told<I extends ListItem> = { readonly report: ListReport<I>; readonly answer: ListReport<I> | undefined };

/** What the list is told: a report by a source (the object standing for it), or the sources rendered now. */
type ListAction<S, I extends ListItem> =
	| { readonly kind: "report"; readonly by: S; readonly report: ListReport<I> }
	| { readonly kind: "sources"; readonly sources: readonly S[] };

/** The facts and the list shown for them. */
type Kept<S, Q, I extends ListItem, T> = {
	readonly facts: Facts<S, I>;
	readonly shown: ShownList<Q, I, T> | undefined;
};

function firstFacts<S extends ListSource, I extends ListItem>(sources: readonly S[]): Facts<S, I> {
	return rendering({ sources: [], standing: new Map(), reports: new Map() }, sources);
}

/**
 * `before` once `sources` are rendered: a source that lives on (its key held with its component as before) keeps the
 * object standing for it and what it told; every other one of `before` is gone with what it told.
 */
function rendering<S extends ListSource, I extends ListItem>(before: Facts<S, I>, sources: readonly S[]): Facts<S, I> {
	const standing = new Map<string, S>();
	const reports = new Map<S, Told<I>>();
	for (const source of sources) {
		const stands = standingFor(before.standing, source);
		standing.set(source.key, stands);
		const told = before.reports.get(stands);
		if (told !== undefined) reports.set(stands, told);
	}
	return { sources, standing, reports };
}

/**
 * The object standing for `source` by `standing`: the one that stood under its key with its component, else `source`
 * itself (first rendered now: nothing stood under its key, or another component did).
 */
function standingFor<S extends ListSource>(standing: ReadonlyMap<string, S>, source: S): S {
	const stood = standing.get(source.key);
	return stood?.component === source.component ? stood : source;
}

/**
 * What `source` told last, by `facts`: nothing in the render that first holds it, whatever stood under its key (the
 * facts follow the rendered sources a commit later).
 */
function toldBy<S extends ListSource, I extends ListItem>(facts: Facts<S, I>, source: S): Told<I> | undefined {
	return facts.reports.get(standingFor(facts.standing, source));
}

/**
 * The list for `asked` by `facts`, after `kept` (the facts before, and the list shown for them): see the file's head
 * for its rules.
 */
function listedAfter<S extends ListSource, Q extends { readonly query: string }, I extends ListItem, T>(
	kept: Kept<S, Q, I, T>,
	facts: Facts<S, I>,
	asked: Q,
	groups: readonly ListGroup<S, T>[],
	limits: ListLimits,
): ShownList<Q, I, T> | undefined {
	const last = kept.shown;
	// A source is gone: the last list may show what it found, so its items don't stay, also not while a report is out
	// or nothing is found yet. Its order does: what is shown keeps its place.
	const left = [...kept.facts.standing.values()].some((source) => facts.standing.get(source.key) !== source);
	const waits = !groups.every((group) =>
		group.sources.every((source) => toldBy(facts, source)?.report.query === asked.query),
	);
	if (waits && (!left || last === undefined)) return last;
	const { lists, errors, searching } = answered(asked, groups, facts, limits);
	// The groups showing an item found for this query, in the fixed order.
	const found = [...lists.values()].filter((group) => group.found > 0).map((group) => group.key);
	// Nothing found for this query yet while a source still searches: the last list's groups stay in place of
	// "Searching…", stale whole. Its failures don't: they are an earlier query's.
	if (!left && found.length === 0 && searching && last !== undefined && last.groups.length > 0)
		return { asked: last.asked, groups: last.groups.map((group) => ({ ...group, found: 0 })), errors };
	// The order shown is kept, never one remembered: first the groups that showed an item found for this query, then
	// those showing one now, then the groups of stale items alone as they were shown.
	const first = last?.asked.query === asked.query ? last.groups.filter((group) => group.found > 0) : [];
	const places = new Set([
		...first.map((group) => group.key).filter((key) => found.includes(key)),
		...found,
		...(last?.groups ?? []).map((group) => group.key),
		...lists.keys(),
	]);
	const shown = [...places].flatMap((key) => {
		const list = lists.get(key);
		return list === undefined ? [] : [list];
	});
	return { asked, groups: shown, errors };
}

/**
 * What `groups` show for `asked` by `facts`, in their fixed order: each group's items (`lists`: those found for the
 * query, then the stale ones in the room left), the groups that failed, and whether a source still searches.
 */
function answered<S extends ListSource, Q extends { readonly query: string }, I extends ListItem, T>(
	asked: Q,
	groups: readonly ListGroup<S, T>[],
	facts: Facts<S, I>,
	limits: ListLimits,
): {
	readonly lists: ReadonlyMap<string, ShownGroup<I, T>>;
	readonly errors: ShownList<Q, I, T>["errors"];
	readonly searching: boolean;
} {
	const lists = new Map<string, ShownGroup<I, T>>();
	const errors: { key: string; title: T; error: string }[] = [];
	let searching = false;
	for (const group of groups) {
		// Each source's last answer: this query's (its report for it), or an earlier one while it found nothing yet.
		const fresh: ListReport<I>[] = [];
		const stale: ListReport<I>[] = [];
		for (const source of group.sources) {
			const told = toldBy(facts, source);
			const report = told?.report.query === asked.query ? told.report : undefined;
			if (report?.done !== true) searching = true;
			if (told?.answer !== undefined) (told.answer === report ? fresh : stale).push(told.answer);
		}
		const reported = [...fresh, ...stale];
		const limit = reported.some(({ step }) => step === true) ? limits.step : limits.group;
		// What was found for this query comes first: a stale item never takes its place, only the room left.
		const found = onceEach(fresh.flatMap((report) => report.items).sort(byRank)).slice(0, limit);
		const keys = new Set(found.map((item) => item.key));
		const old = stale.flatMap((report) => report.items).filter((item) => !keys.has(item.key));
		const rest = onceEach(old.sort(byRank)).slice(0, limit - found.length);
		if (found.length + rest.length === 0) {
			const error = fresh.find((report) => report.error !== undefined)?.error;
			if (error !== undefined) errors.push({ key: group.key, title: group.title, error });
			continue;
		}
		lists.set(group.key, { key: group.key, title: group.title, items: [...found, ...rest], found: found.length });
	}
	return { lists, errors, searching };
}

/** `items` with an item two sources found kept once, the first (the best ranked: `items` come sorted). */
function onceEach<I extends ListItem>(items: readonly I[]): readonly I[] {
	const seen = new Set<string>();
	return items.filter((item) => {
		if (seen.has(item.key)) return false;
		seen.add(item.key);
		return true;
	});
}

/**
 * Orders two groups as the list shows them: people and agents (`rank` 0), things here (1), then the others (2), each in
 * plugin order.
 */
export function groupOrder(
	a: { readonly rank: number; readonly plugin: string },
	b: { readonly rank: number; readonly plugin: string },
): number {
	return a.rank - b.rank || (a.plugin < b.plugin ? -1 : a.plugin > b.plugin ? 1 : 0);
}

/** A mention type's group's place: people and agents first, things here second, every other type after. */
export function groupRank(group: "people" | "things" | "own"): number {
	return group === "people" ? 0 : group === "things" ? 1 : 2;
}
