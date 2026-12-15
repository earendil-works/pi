// A list of what mention sources report per query (target §18, "Mentions on the page"), as the composer's `@` list and
// the command menu's Go to show it: each source reports for a query, never returns; a report for another query than
// the current one (a late answer) or from a source no longer rendered (one a reload replaced) is dropped; the list
// answers once every source reported for the current query, keeping the last one (stale) until then. Groups come in a
// fixed order (`groupOrder`: people and agents, things here, then each other type in plugin order), and a group
// arriving late for the query joins below the groups shown, so it never moves what Enter picks; within a group by
// score, then label (`byRank`), an item two sources found once (by its key), at most the group's limit (a longer one
// for a group answering a path's step). A group whose sources found nothing and one of which failed is named in
// `errors` with why, in place of nothing found.

import { useCallback, useMemo, useReducer, useState } from "react";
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

/** A group of the list: its key, its title (as its user writes it) and its sources, each by its key. */
export type ListGroup<S extends { readonly key: string }, T> = {
	readonly key: string;
	readonly title: T;
	readonly sources: readonly S[];
};

/** A group as the list shows it. */
export type ShownGroup<I extends ListItem, T> = {
	readonly key: string;
	readonly title: T;
	readonly items: readonly I[];
};

/** The list as answered: for what it was asked (`asked`, whose `query` it answers), its groups shown. */
export type ShownList<Q, I extends ListItem, T> = {
	readonly asked: Q;
	readonly groups: readonly ShownGroup<I, T>[];
	/** The groups whose sources found nothing and one of which failed, with why, in the groups' order. */
	readonly errors: readonly { readonly key: string; readonly title: T; readonly error: string }[];
};

/** How many items a group shows: a plain one, one answering a path's step. */
export type ListLimits = { readonly group: number; readonly step: number };

/** The list (see the file's head). */
export type ReportedList<S, Q, I extends ListItem, T> = {
	/** The sources to render, every group's. */
	readonly sources: readonly S[];
	/** A source's reporter: the same function for the same source. */
	readonly reporterOf: (source: S) => (report: ListReport<I>) => void;
	/** The list last answered (stale until every source reported for the current query); none before the first. */
	readonly shown: ShownList<Q, I, T> | undefined;
	/** Whether every source is done with the current query. */
	readonly done: boolean;
	/** Why a source's search for the current query failed, the first one's: said where nothing was found. */
	readonly error: string | undefined;
};

/**
 * The list of `groups`' sources' reports for `asked` (its `query`), `limits` per group. `onReport` (a stable function,
 * a `dispatch`) is told every report, late ones too: what exists is named by them all (the composer's text becoming a
 * chip).
 */
export function useReportedList<
	S extends { readonly key: string },
	Q extends { readonly query: string },
	I extends ListItem,
	T,
>(
	asked: Q,
	groups: readonly ListGroup<S, T>[],
	limits: ListLimits,
	onReport?: (report: ListReport<I>) => void,
): ReportedList<S, Q, I, T> {
	const { query } = asked;
	const sources = useMemo(() => groups.flatMap((group) => group.sources), [groups]);
	// Declared here, it reads this render's query and sources (React runs a queued report with the latest reducer).
	const [state, dispatch] = useReducer(
		(before: ListState<Q, I, T>, { source, report }: { readonly source: S; readonly report: ListReport<I> }) => {
			if (report.query !== query || !sources.includes(source)) return before;
			const reports = new Map(before.reports).set(source.key, report);
			if (!sources.every((each) => reports.get(each.key)?.query === query)) return { ...before, reports };
			return { reports, ...answered(asked, groups, reports, before, limits) };
		},
		undefined,
		emptyState<Q, I, T>,
	);
	const [reporters] = useState(() => new WeakMap<S, (report: ListReport<I>) => void>());
	const reporterOf = useCallback(
		(source: S) => {
			let reporter = reporters.get(source);
			if (reporter === undefined) {
				reporter = (report) => {
					onReport?.(report);
					dispatch({ source, report });
				};
				reporters.set(source, reporter);
			}
			return reporter;
		},
		[reporters, onReport],
	);
	const done = sources.every((source) => {
		const reported = state.reports.get(source.key);
		return reported?.query === query && reported.done;
	});
	const error = sources
		.map((source) => state.reports.get(source.key))
		.find((reported) => reported?.query === query && reported.error !== undefined)?.error;
	// The same answer while nothing in it changed: a memo or effect keyed on it reruns only for a change.
	const shown = state.shown;
	return useMemo(() => ({ sources, reporterOf, shown, done, error }), [sources, reporterOf, shown, done, error]);
}

/** The list's state: each source's last report by key, the groups' order for a query, the list answered. */
type ListState<Q, I extends ListItem, T> = {
	readonly reports: ReadonlyMap<string, ListReport<I>>;
	readonly order: { readonly query: string; readonly keys: readonly string[] };
	readonly shown: ShownList<Q, I, T> | undefined;
};

function emptyState<Q, I extends ListItem, T>(): ListState<Q, I, T> {
	return { reports: new Map(), order: { query: "", keys: [] }, shown: undefined };
}

/**
 * The list for `asked` from `reports` (each its query's): each group's items by rank, its limit, and the groups' order:
 * the order they first showed in for this query (`before`), a group with items for the first time below them.
 */
function answered<S extends { readonly key: string }, Q extends { readonly query: string }, I extends ListItem, T>(
	asked: Q,
	groups: readonly ListGroup<S, T>[],
	reports: ReadonlyMap<string, ListReport<I>>,
	before: ListState<Q, I, T>,
	limits: ListLimits,
): Pick<ListState<Q, I, T>, "order" | "shown"> {
	const keys = before.order.query === asked.query ? [...before.order.keys] : [];
	const lists = new Map<string, ShownGroup<I, T>>();
	const errors: { key: string; title: T; error: string }[] = [];
	for (const group of groups) {
		const reported = group.sources.flatMap((source) => {
			const report = reports.get(source.key);
			return report === undefined ? [] : [report];
		});
		const limit = reported.some(({ step }) => step === true) ? limits.step : limits.group;
		const items = onceEach(reported.flatMap((report) => report.items).sort(byRank)).slice(0, limit);
		if (items.length === 0) {
			const error = reported.find((report) => report.error !== undefined)?.error;
			if (error !== undefined) errors.push({ key: group.key, title: group.title, error });
			continue;
		}
		lists.set(group.key, { key: group.key, title: group.title, items });
		if (!keys.includes(group.key)) keys.push(group.key);
	}
	const shown = keys.flatMap((key) => {
		const list = lists.get(key);
		return list === undefined ? [] : [list];
	});
	return { order: { query: asked.query, keys }, shown: { asked, groups: shown, errors } };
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
