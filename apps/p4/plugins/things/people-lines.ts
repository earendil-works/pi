// The people lists of the person and group pages (target §10): their secondary lines' words, read once per list (who
// manages a group, how someone came into one: every source of theirs), the managing workspace named by id as
// `FromLabel` names one (`useTargetNames`: a workspace off the reader's paths is named nowhere, and the line says so in
// fixed words, also while its name loads), and the join of such a list's rows by id (one entry per group or person).

import type { PluginName } from "@earendil-works/p4/v1";
import { compareNames, type ManagedBy, type Named, type Source, type WorkspaceId } from "@earendil-works/p4/v1";
import {
	PluginTitles,
	useMessages,
	useMessageText,
	useNames,
	useRegistry,
	useTargetNames,
} from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { page } from "./page-messages.ts";

/** The words of a people list's secondary lines: who manages a group, how someone came into one. */
export type PeopleTexts = {
	/**
	 * "Managed by Family" (`workspaceName`: the managing workspace's name, `undefined` off the reader's paths), the
	 * owners, a share's, a provider's, a plugin's.
	 */
	manager(managedBy: ManagedBy, workspaceName: string | undefined): string;
	/** One text per kind of source among `sources`, in their order. */
	sources(sources: readonly Source[]): string;
};

/** The texts of a people list, read once for the whole list (one subscription to the plugins' titles, not a row's). */
export function usePeopleTexts(): PeopleTexts {
	const { t } = useMessages(page);
	const titles = useRegistry(PluginTitles);
	const text = useMessageText();
	// One object while the language and the plugins' titles stay.
	return useMemo((): PeopleTexts => {
		const pluginTitle = (plugin: PluginName) => {
			const title = titles?.get(plugin)?.title;
			return title === undefined ? plugin : text(title);
		};
		return {
			manager: (managedBy, workspaceName) => {
				switch (managedBy.kind) {
					case "people":
						return t("managedByOwners");
					case "workspace":
						return workspaceName === undefined ? t("managedElsewhere") : t("managedByNamed", workspaceName);
					case "provider":
						return t("managedByProvider", managedBy.name);
					case "plugin":
						return t("managedByProvider", pluginTitle(managedBy.plugin));
				}
			},
			sources: (sources) => {
				const texts = new Set<string>();
				for (const source of sources) {
					switch (source.kind) {
						case "person":
						case "agent":
						case "manual":
							texts.add(t("addedByHand"));
							break;
						case "thing":
							texts.add(t("throughShare"));
							break;
						case "provider":
							texts.add(t("fromSource", source.name));
							break;
						case "plugin":
							texts.add(t("fromSource", pluginTitle(source.plugin)));
							break;
					}
				}
				return [...texts].join(" · ");
			},
		};
	}, [t, titles, text]);
}

/**
 * The name of the workspace managing a group, by `useTargetNames`: a workspace on the reader's own paths is named
 * (present or inert; the root's word for the root); `undefined` off them, while it loads, and for a manager that is no
 * workspace (nothing asked).
 */
export function useManagingWorkspace(managedBy: ManagedBy): string | undefined {
	const managing = managedBy.kind === "workspace" ? managedBy.workspace : undefined;
	const named = useTargetNames({ workspaces: managing === undefined ? NO_WORKSPACES : [managing] });
	const names = useNames();
	const row = managing === undefined ? undefined : named.workspaces.get(managing);
	return row === undefined ? undefined : names.place(row.kind, row.name);
}

const NO_WORKSPACES: readonly WorkspaceId[] = [];

/** One entry of a list joined by id: its first row and every source among its rows. */
export type Joined<R> = { readonly row: R; readonly sources: readonly Source[] };

/**
 * `rows` (one per source, as `Group.members` and `Person.groups` come) joined by `keyOf` (the person's or the group's
 * id), one entry each, sorted by name (`compareNames`, the id breaking ties).
 */
export function joinedBy<R extends Named & { readonly source: Source }, K>(
	rows: readonly R[],
	keyOf: (row: R) => K,
): Joined<R>[] {
	const byId = new Map<K, { row: R; sources: Source[] }>();
	for (const row of rows) {
		const key = keyOf(row);
		const joined = byId.get(key);
		if (joined === undefined) byId.set(key, { row, sources: [row.source] });
		else joined.sources.push(row.source);
	}
	return [...byId.values()].sort((a, b) => compareNames(a.row, b.row));
}
