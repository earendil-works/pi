// Thing kinds as mention types on the page (target §18, "Thing kinds"): a kind opts in with `thingMention(self, Kind,
// { title, Icon })` beside its `thingPage`, and its things join the suggestions' "Things here" group: the things linked
// in the place the source looks in (the composer's workspace, or a place a chip added; a thing two places list shows
// once, keyed by its id) or coming down to it that the person is let in on (`useThings`: held whole, once per page,
// filtered by words at each keystroke: no request), each labelled by its name, its hint the kind's title and, for a
// thing coming down from above or living in a place a chip added, that workspace (two notebooks named alike told
// apart). The list is split by kind once per list value (`rowsOfKind`), so a keystroke walks only the kind's own
// things. Its chip is the kind's icon and the thing's name, the kind's title in the tooltip; a click opens the thing. A
// failed list says why in the suggestions; a refused one is nothing found.

import type { FacetSelf, MessageData, ThingKind, ThingListRow, WorkspaceId } from "@earendil-works/p4/v1";
import {
	type Target,
	useErrorText,
	useMessages,
	useMessageText,
	useNames,
	usePathRows,
	useThings,
} from "@earendil-works/p4/v1/web";
import { type ComponentType, useEffect, useMemo } from "react";
import { defineMentionType } from "./contract.ts";
import type { SourceItem, SourceProps } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { registerMentionType } from "./own.web.ts";
import { rankLabel, topItems } from "./rank.ts";
import { ThingSubject } from "./thing-subject.ts";

/** What a thing kind gives its mentions on the page: its title and icon (its `thingPage`'s). */
export type ThingMentionPage = { readonly title: MessageData; readonly icon: ComponentType };

/** Makes things of `Kind` mentionable on the page, in the "Things here" group. */
export function thingMention(self: FacetSelf, Kind: Pick<ThingKind, "name">, page: ThingMentionPage): void {
	const type = defineMentionType(Kind.name, ThingSubject);
	const kind = Kind.name;
	const kindTitle = page.title;
	/** The things of the kind matching the query in one place: those linked there or coming down to it. */
	const Source = ({ query, scope, base, report }: SourceProps<ThingSubject>) => {
		const { t } = useMessages(messages);
		const text = useMessageText();
		const { workspace } = scope;
		const list = useThings(workspace);
		const rows = list.kind === "ready" ? rowsOfKind(list.rows, kind) : undefined;
		const names = usePlaceNames(workspace);
		const errorText = useErrorText();
		const error = list.kind === "failed" ? errorText(list.error) : undefined;
		useEffect(() => {
			// While the page's list loads the source reports nothing, so the list waits for it (a moment: the list is the
			// page's) and its group takes its fixed place; a list refused is nothing found, a failed one says why.
			if (rows === undefined) {
				if (error !== undefined) report({ query, items: [], done: true, error });
				else if (list.kind !== "loading") report({ query, items: [], done: true });
				return;
			}
			const title = text(kindTitle);
			const items: SourceItem<ThingSubject>[] = [];
			for (const row of rows) {
				const score = rankLabel(query, row.name);
				if (score <= 0) continue;
				// Where it comes from, or, in a place a chip added, where it lives: the composer's own place goes unsaid.
				const from = row.from ?? (base ? undefined : workspace);
				const place = from === undefined ? undefined : names.get(from);
				items.push({
					key: row.thing,
					subject: { workspace, thing: row.thing },
					label: row.name,
					hint: place === undefined ? title : t("thingFrom", title, place),
					score,
				});
			}
			report({ query, items: topItems(items), done: true });
		}, [query, rows, names, list.kind, error, workspace, base, report, text, t]);
		return null;
	};
	registerMentionType(
		self,
		type,
		{
			title: messages.message("thingsHere"),
			icon: page.icon,
			source: Source,
			open: ({ workspace, thing }) => ({ kind: "target", target: { kind: "thing", workspace, thing } }),
			describe: () => kindTitle,
		},
		"things",
	);
}

/**
 * Each list value's things a person may mention (let in, named, shown here: a Hide holder's rows of things hidden here
 * are only how they would show), by kind: split once, shared by every kind's source.
 */
const byKind = new WeakMap<readonly ThingListRow[], ReadonlyMap<string, readonly ThingListRow[]>>();

/** The things of `kind` in `rows` a person may mention (`byKind`). */
export function rowsOfKind(rows: readonly ThingListRow[], kind: string): readonly ThingListRow[] {
	let split = byKind.get(rows);
	if (split === undefined) {
		const kinds = new Map<string, ThingListRow[]>();
		for (const row of rows) {
			if (!row.letIn || row.hidden || row.name === "") continue;
			const same = kinds.get(row.kind);
			if (same === undefined) kinds.set(row.kind, [row]);
			else same.push(row);
		}
		split = kinds;
		byKind.set(rows, split);
	}
	return split.get(kind) ?? NO_ROWS;
}

const NO_ROWS: readonly ThingListRow[] = [];

/**
 * The names of the workspaces on the path down to `workspace`, by id: where a thing coming down comes from (the
 * reader is present or inert on each, so its name is theirs to see; the root by its word). Empty while the path loads.
 */
function usePlaceNames(workspace: WorkspaceId): ReadonlyMap<string, string> {
	const target = useMemo<Target>(() => ({ kind: "workspace", workspace }), [workspace]);
	const path = usePathRows(target);
	const rows = path.kind === "ready" ? path.rows : undefined;
	const names = useNames();
	return useMemo(() => new Map(rows?.map((row) => [row.workspace, names.place(row.kind, row.name)])), [rows, names]);
}
