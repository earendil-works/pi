// The people lists of the person and group pages (target §10): their rows' secondary lines, read once per list. A
// managing workspace off the reader's paths is left unnamed and fixed words say so, also while its name loads; a
// managing or adding plugin is named by its manifest's title (`PluginInfo`, held once for each plugin the list shows),
// by its name while that isn't known.

import type { PluginName } from "@earendil-works/pi-roam/v1";
import { compareNames, groupRosterPlugin, type ManagedBy, type Named, type Source } from "@earendil-works/pi-roam/v1";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { usePluginInfo } from "@earendil-works/pi-roam/v1/web/kit";
import { useMemo } from "react";
import { page } from "./page-messages.ts";

/** The words of a people list's secondary lines: who manages a group, how someone came into one. */
export type PeopleTexts = {
	/**
	 * "Managed by Family" (`workspaceName`: the managing workspace's name, `undefined` off the reader's paths), the
	 * owners, a share's, a plugin's or its named source's (a provider's, a roster's).
	 */
	manager(managedBy: ManagedBy, workspaceName: string | undefined): string;
	/** The displayed name of a plugin that manages roster entries. */
	pluginTitle(plugin: PluginName): string;
	/** One text per kind of source among `sources`, in their order. */
	sources(sources: readonly Source[]): string;
};

/**
 * The texts of a people list, read once for the whole list: `plugins` the plugins its rows name (`pluginsNamedBy`, one
 * array while they stay), each held once, not per row.
 */
export function usePeopleTexts(plugins: readonly PluginName[]): PeopleTexts {
	const { t } = useMessages(page);
	const shown = usePluginInfo(plugins);
	// One object while the language and the plugins' titles stay.
	return useMemo((): PeopleTexts => {
		const pluginTitle = (plugin: PluginName) => shown?.get(plugin)?.title ?? plugin;
		// A plugin's named source (a sign-in provider's, a roster's) by its roster plugin's title, else by its name.
		const sourceTitle = (by: Extract<ManagedBy, { readonly kind: "plugin" }>) => {
			if (by.name === undefined) return pluginTitle(by.plugin);
			const plugin = groupRosterPlugin(by);
			return plugin === undefined ? by.name : pluginTitle(plugin);
		};
		return {
			pluginTitle,
			manager: (managedBy, workspaceName) => {
				switch (managedBy.kind) {
					case "people":
						return t("managedByOwners");
					case "workspace":
						return workspaceName === undefined ? t("managedElsewhere") : t("managedByNamed", workspaceName);
					case "plugin":
						return t("managedByProvider", sourceTitle(managedBy));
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
						case "plugin":
							texts.add(t("fromSource", sourceTitle(source)));
							break;
					}
				}
				return [...texts].join(" · ");
			},
		};
	}, [t, shown]);
}

/** The texts of a group's own lines: those of its one manager `managedBy` (none while it isn't known). */
export function useManagerTexts(managedBy: ManagedBy | undefined): PeopleTexts {
	return usePeopleTexts(useMemo(() => (managedBy === undefined ? [] : pluginsNamedBy([managedBy], [])), [managedBy]));
}

/** The plugins that `managers` and `sources` name (a plugin, or a roster's plugin), each once, sorted. */
export function pluginsNamedBy(managers: readonly ManagedBy[], sources: readonly Source[]): PluginName[] {
	const names = new Set<PluginName>();
	const add = (plugin: PluginName | undefined) => {
		if (plugin !== undefined) names.add(plugin);
	};
	for (const by of [...managers, ...sources]) {
		if (by.kind === "plugin") add(by.name === undefined ? by.plugin : groupRosterPlugin(by));
	}
	return [...names].sort();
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
