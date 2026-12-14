// Workspaces on the page (target §18, "Mentions on the page"): a group of their own in the `@` list, the workspaces the
// person has a role in, anywhere (`useRolePlaces` under Pi: held whole, once per page, filtered at each keystroke: no
// request), of the workspace kinds that hold workspaces (`ThingKindsView`'s, so sessions, leaves, never reach the
// page), the composer's own place left out. Each is labelled by its place name (`useNames().place`: the root as
// "Global"), its hint the path above it without the root, where every path starts ("webshop › api"), its icon its
// kind's. A bare `@` lists them (the best by label), a typed query only those it matches by a word, a prefix or a
// substring (`rankLabel` 50 or more), never letters merely in order. A chip of one (the generic chip) adds the
// workspace to where the composer's sources look (`scope`); a click opens it. Only in the composer's own place: a place a
// chip added holds nothing and finds nothing. A failed list (the kinds, the places) says why in the suggestions; a
// refused one is nothing found.

import {
	type FacetSelf,
	type KindName,
	PI_WORKSPACE,
	type RolePlaceRow,
	ThingKindsView,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import {
	FolderIcon,
	type Names,
	useErrorText,
	useHeld,
	useKindIcon,
	useNames,
	useRolePlaces,
} from "@earendil-works/p4/v1/web";
import { type ComponentType, createElement, useEffect, useMemo } from "react";
import { WorkspaceMention, type WorkspaceSubject } from "./contract.ts";
import { mentionType, type SourceItem, type SourceProps } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { NothingFound } from "./own.web.ts";
import { rankLabel, topItems } from "./rank.ts";

/** Registers workspaces on the page: a group of their own. */
export function workspaceMentionPage(self: FacetSelf): void {
	mentionType(self, WorkspaceMention, {
		title: messages.message("workspaces"),
		icon: FolderIcon,
		source: WorkspaceSource,
		open: ({ workspace }) => ({ kind: "target", target: { kind: "workspace", workspace } }),
		scope: ({ workspace }) => ({ workspace }),
		describe: () => messages.message("workspaceMention"),
	});
}

/** A place the source may offer: its id, its label and hint as the list shows them, its kind's icon. */
export type Place = {
	readonly workspace: WorkspaceId;
	readonly label: string;
	readonly hint: string | undefined;
	readonly icon: ComponentType;
};

/** What the source reads of the kinds: the workspace kinds. */
const WORKSPACE_KINDS = ["workspaceKinds"] as const;

/**
 * The workspaces matching the query; one list of places, in the composer's own place only (`base`). Exported for its
 * stand-in test.
 */
export function WorkspaceSource(props: SourceProps<WorkspaceSubject>) {
	return props.base ? createElement(WorkspaceKinds, props) : createElement(NothingFound, props);
}

/** The workspaces matching the query, once the kinds that hold workspaces are known. */
function WorkspaceKinds(props: SourceProps<WorkspaceSubject>) {
	const view = useHeld(ThingKindsView, {}, WORKSPACE_KINDS);
	const kinds = view.kind === "ready" ? view.held.data.workspaceKinds : undefined;
	const holding = useMemo(
		() => (kinds === undefined ? undefined : Object.values(kinds).filter((kind) => !kind.leaf)),
		[kinds],
	);
	// While the kinds load the source reports nothing, so the list waits for it and its group takes its fixed place;
	// kinds that couldn't be had end its part of the list, with why.
	if (view.kind === "failed") return createElement(NothingFound, { ...props, error: view.error });
	if (view.kind === "unavailable")
		return createElement(NothingFound, { ...props, ...(view.why === undefined ? {} : { error: view.why }) });
	return holding === undefined ? null : createElement(Places, { ...props, kinds: holding });
}

/** The workspaces of `kinds` the person has a role in matching the query, the composer's own place left out. */
function Places({
	query,
	where,
	report,
	kinds,
}: SourceProps<WorkspaceSubject> & { readonly kinds: readonly { readonly name: KindName }[] }) {
	const held = useRolePlaces(PI_WORKSPACE, { kinds });
	const rows = held.kind === "ready" ? held.rows : undefined;
	const names = useNames();
	const iconOf = useKindIcon();
	const errorText = useErrorText();
	const error = held.kind === "failed" ? errorText(held.error) : undefined;
	const places = useMemo(
		() => (rows === undefined ? undefined : placesOf(rows, names, iconOf)),
		[rows, names, iconOf],
	);
	useEffect(() => {
		// While the page's list loads the source reports nothing; a list refused (no role anywhere) is nothing found.
		if (places === undefined) {
			if (held.kind !== "loading")
				report({ query, items: [], done: true, ...(error === undefined ? {} : { error }) });
			return;
		}
		report({ query, items: matchingPlaces(places, query, where.workspace), done: true });
	}, [query, places, held.kind, error, where.workspace, report]);
	return null;
}

/** `rows` as the list shows them: each by its place name, its hint the path above it without the root. */
export function placesOf(
	rows: readonly RolePlaceRow[],
	names: Pick<Names, "place">,
	iconOf: (kind: KindName) => ComponentType,
): readonly Place[] {
	return rows.map((row) => {
		// The path from Pi down to the place, itself last: Pi left out, where every path starts.
		const above = row.path
			.slice(1, -1)
			.map((step) => step.name)
			.join(" › ");
		return {
			workspace: row.workspace,
			label: names.place(row.kind, row.name),
			hint: above === "" ? undefined : above,
			icon: iconOf(row.kind),
		};
	});
}

/** The lowest score a typed query lists: a substring (`rankLabel`'s 50), a word or a prefix. */
const MATCH_MIN = 50;

/**
 * The best of `places` for `query`, `own` (the composer's place) left out: every one for a bare `@` (`rankLabel`'s
 * 1), else those matching by a word, a prefix or a substring.
 */
export function matchingPlaces(
	places: readonly Place[],
	query: string,
	own: WorkspaceId,
): readonly SourceItem<WorkspaceSubject>[] {
	const bare = query.trim() === "";
	const items: SourceItem<WorkspaceSubject>[] = [];
	for (const { workspace, label, hint, icon: Icon } of places) {
		if (workspace === own) continue;
		const score = rankLabel(query, label);
		if (!bare && score < MATCH_MIN) continue;
		items.push({
			key: workspace,
			subject: { workspace },
			label,
			...(hint === undefined ? {} : { hint }),
			icon: Icon,
			score,
		});
	}
	return topItems(items);
}
