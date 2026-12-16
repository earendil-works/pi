// The menu's "Go to" (target §21, "Commands and keys"; §18, "Mentions on the page"): once a query is typed, the root
// page renders the source of every mention type with both a `source` and an `open`, with `purpose: "open"`, looking at
// the menu's workspace (`scope`, the menu's own: `base`), and lists what they report for the query as rows a pick opens,
// as the composer's `@` list does (the mentions plugin's `useReportedList`: late answers dropped, the list answering
// once every source did, the last list kept until an item is found and what a source still searching found before kept
// after that, both stale, groups in their fixed order, a late group below, by rank, an item once), 5 per group (3 on a
// phone); a group whose search failed and found nothing says why in its place (`Found.error`). An item is a row only
// where its type's `open` answers a target (`links.open`); one opening a session's side pane (a file) has nowhere to
// open in the menu and is left out.

import type { JsonValue, MessageData, TableItem, WorkspaceId } from "@earendil-works/p4/v1";
import type { MentionWhere } from "@earendil-works/p4/v1/mentions";
import { type Destination, type Target, useNarrowViewport, useRegistry } from "@earendil-works/p4/v1/web";
import {
	type Found,
	groupOrder,
	groupRank,
	type ListGroup,
	type ListReport,
	type MentionTypeEntry,
	MentionTypes,
	type ShownList,
	useReportedList,
} from "@earendil-works/p4/v1/web/mentions";
import { type ComponentType, memo, type ReactNode, useCallback, useMemo } from "react";

/** A row of Go to: what it names, shown as the source said, and where a pick goes. */
export type GoToItem = {
	readonly key: string;
	readonly label: string;
	readonly hint: string | undefined;
	readonly icon: ComponentType;
	readonly score: number;
	readonly target: Target;
	readonly to: Destination | undefined;
};

/**
 * Go to for a query at a workspace: its sources to render (they draw nothing), the list as last answered (its groups,
 * each saying which of its items are stale, and the groups that failed), whether every source is done.
 */
export type GoTo = {
	readonly sources: ReactNode;
	readonly shown: ShownList<{ readonly query: string }, GoToItem, MessageData> | undefined;
	readonly done: boolean;
};

/** Go to for `query` (not empty) at `workspace`; nothing found yet while it is `undefined` (Global's id loading). */
export function useGoTo(query: string, workspace: WorkspaceId | undefined): GoTo {
	const types = useRegistry(MentionTypes);
	const narrow = useNarrowViewport();
	const where = useMemo<MentionWhere | undefined>(
		() => (workspace === undefined ? undefined : { workspace }),
		[workspace],
	);
	const groups = useMemo(() => groupsOf(types), [types]);
	const asked = useMemo(() => ({ query }), [query]);
	const list = useReportedList<Source, { readonly query: string }, GoToItem, MessageData>(
		asked,
		groups,
		narrow ? PHONE : DESKTOP,
	);
	if (where === undefined) return { sources: null, shown: list.shown, done: false };
	const sources = list.sources.map((source) => (
		<TypeSource
			Source={source.component}
			entry={source.entry}
			key={source.key}
			query={query}
			report={list.reporterOf(source)}
			where={where}
		/>
	));
	return { sources, shown: list.shown, done: list.done };
}

/** How many rows a group shows: on a desktop, on a phone (Go to answers no path's step). */
const DESKTOP = { group: 5, step: 5 } as const;
const PHONE = { group: 3, step: 3 } as const;

/** A mention type Go to renders the source of: its key, the source's component, the type. */
type Source = {
	readonly key: string;
	readonly component: NonNullable<MentionTypeEntry["page"]["source"]>;
	readonly entry: MentionTypeEntry;
};

/** The types with a source and an `open`, in their groups, in the fixed order. */
function groupsOf(
	types: ReadonlyMap<string, TableItem<MentionTypeEntry>> | undefined,
): readonly ListGroup<Source, MessageData>[] {
	const groups = new Map<
		string,
		{ key: string; title: MessageData; rank: number; plugin: string; sources: Source[] }
	>();
	for (const { value: entry, plugin } of types?.values() ?? []) {
		const component = entry.page.source;
		if (component === undefined || entry.page.open === undefined) continue;
		const key = entry.group === "own" ? entry.type.name : entry.group;
		const group = groups.get(key) ?? {
			key,
			title: entry.page.title,
			rank: groupRank(entry.group),
			plugin,
			sources: [],
		};
		group.sources.push({ key: entry.type.name, component, entry });
		groups.set(key, group);
	}
	return [...groups.values()].sort(groupOrder);
}

/** One type's source, rendered for the query; its items made rows where its `open` answers a target. */
const TypeSource = memo(function TypeSource(props: {
	readonly Source: Source["component"];
	readonly entry: MentionTypeEntry;
	readonly query: string;
	readonly where: MentionWhere;
	readonly report: (found: ListReport<GoToItem>) => void;
}) {
	const { Source, entry, query, where, report } = props;
	const open = entry.page.open;
	const mapped = useCallback(
		(found: Found<JsonValue>) => {
			const items: GoToItem[] = [];
			for (const item of found.items) {
				const at = open?.(item.subject, item.label, where);
				if (at?.kind !== "target") continue;
				items.push({
					key: `${entry.type.name}:${item.key}`,
					label: item.label,
					hint: item.hint,
					icon: item.icon ?? entry.page.icon,
					score: item.score,
					target: at.target,
					to: at.to,
				});
			}
			report({ query: found.query, items, done: found.done, error: found.error });
		},
		[entry, open, where, report],
	);
	return <Source base purpose="open" query={query} report={mapped} scope={where} where={where} />;
});
