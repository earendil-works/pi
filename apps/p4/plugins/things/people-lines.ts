// The people lists of the person and group pages (target §10): their secondary lines' words, read once per list (who
// manages a group, how someone came into one: every source of theirs), the managing workspace named from its own hold
// as `FromLabel` names one (a workspace off the reader's paths is denied, and the line says so in fixed words, also
// while the hold loads), and the join of such a list's rows by id (one entry per group or person).

import type { PluginName } from "@earendil-works/p4/v1";
import { compareNames, type ManagedBy, type Named, type Source } from "@earendil-works/p4/v1";
import { PluginTitles, useMessages, useMessageText, useNames, useRegistry } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { page } from "./page-messages.ts";
import { useWorkspaceInfo } from "./workspace-info.ts";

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
 * The name of the workspace managing a group, from its own hold: a workspace on the reader's own paths answers present
 * or inert with its name (the root's word for the root); `undefined` off them (denied), while it loads, and for a manager
 * that is no workspace (no hold).
 */
export function useManagingWorkspace(managedBy: ManagedBy): string | undefined {
	const info = useWorkspaceInfo(managedBy.kind === "workspace" ? managedBy.workspace : undefined);
	const names = useNames();
	return info === undefined ? undefined : names.place(info.kind, info.name);
}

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
