// The people lists of the person and group pages (target §10): their rows' secondary lines, read once per list.
// A managing workspace off the reader's paths is left unnamed and fixed words say so, also while its name loads.

import type { PluginName } from "@earendil-works/p4/v1";
import { compareNames, groupRosterPlugin, type ManagedBy, type Named, type Source } from "@earendil-works/p4/v1";
import { useMessages, useMessageText, useRegistry } from "@earendil-works/p4/v1/web";
import { PluginTitles } from "@earendil-works/p4/v1/web/kit";
import { useMemo } from "react";
import { page } from "./page-messages.ts";

/** The words of a people list's secondary lines: who manages a group, how someone came into one. */
export type PeopleTexts = {
	/** "Group", or the syncing plugin's title followed by "group". */
	groupKind(plugin: PluginName | undefined): string;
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
		const titleOf = (plugin: PluginName) => {
			const title = titles?.byName.get(plugin)?.title;
			return title === undefined ? undefined : text(title);
		};
		const pluginTitle = (plugin: PluginName) => titleOf(plugin) ?? plugin;
		const providerTitle = (name: string) => {
			const plugin = groupRosterPlugin(name);
			return plugin === undefined ? name : pluginTitle(plugin);
		};
		return {
			groupKind: (plugin) => {
				const title = plugin === undefined ? undefined : titleOf(plugin);
				return title === undefined ? t("groupView") : t("pickerPluginGroup", title);
			},
			manager: (managedBy, workspaceName) => {
				switch (managedBy.kind) {
					case "people":
						return t("managedByOwners");
					case "workspace":
						return workspaceName === undefined ? t("managedElsewhere") : t("managedByNamed", workspaceName);
					case "provider":
						return t("managedByProvider", providerTitle(managedBy.name));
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
							texts.add(t("fromSource", providerTitle(source.name)));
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
