// The secondary lines of the person and group pages (target §10): who manages a group, and how someone came into one
// (every source of theirs, in words). A managing workspace is named from its own hold, as `FromLabel` names one: a
// workspace on the reader's own paths answers present or inert with its name; one off them is denied, and the line says
// so in fixed words (also while the hold loads). And the join of such a list's rows by id (one entry per group or
// person). Hooks and a pure function.

import { useMessages, useMessageText, useRegistry, useWatch } from "@earendil-works/p4/v1/web";
import type { ManagedBy, Source } from "./contract.ts";
import { compareNames } from "./fold.ts";
import { page } from "./page-messages.ts";
import { PluginTitles, useThingHold } from "./thing-page.ts";
import { Workspace } from "./workspace.ts";

/** Who manages a group, in words: "Managed by Family", the owners, a share's guests, a provider's, a plugin's. */
export function useManagerText(managedBy: ManagedBy): string {
	const { t } = useMessages(page);
	const pluginTitle = usePluginTitle();
	const held = useThingHold(
		Workspace,
		managedBy.kind === "workspace" ? { workspace: managedBy.workspace } : undefined,
	);
	const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
	switch (managedBy.kind) {
		case "people":
			return t("managedByOwners");
		case "workspace":
			return info === undefined ? t("managedElsewhere") : t("managedByNamed", info.name);
		case "thing":
			return t("managedByShare");
		case "provider":
			return t("managedByProvider", managedBy.name);
		case "plugin":
			return t("managedByProvider", pluginTitle(managedBy.plugin));
	}
}

/** How someone came into a group, in words: one text per kind of source among `sources`, in their order. */
export function useSourcesText(): (sources: readonly Source[]) => string {
	const { t } = useMessages(page);
	const pluginTitle = usePluginTitle();
	return (sources) => {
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
	};
}

/** A plugin's title as people read it (`pluginTitle`'s), else its name. */
function usePluginTitle(): (plugin: string) => string {
	const titles = useRegistry(PluginTitles);
	const text = useMessageText();
	return (plugin) => {
		const title = titles?.get(plugin)?.value.title;
		return title === undefined ? plugin : text(title);
	};
}

/** One entry of a list joined by id: its first row and every source among its rows. */
export type Joined<R> = { readonly row: R; readonly sources: readonly Source[] };

/**
 * `rows` (one per source, as `Group.members` and `Person.groups` come) joined by `id`, one entry each, sorted by name
 * (`compareNames`, the id breaking ties).
 */
export function joinedById<R extends { readonly id: string; readonly name: string; readonly source: Source }>(
	rows: readonly R[],
): Joined<R>[] {
	const byId = new Map<string, { row: R; sources: Source[] }>();
	for (const row of rows) {
		const joined = byId.get(row.id);
		if (joined === undefined) byId.set(row.id, { row, sources: [row.source] });
		else joined.sources.push(row.source);
	}
	return [...byId.values()].sort((a, b) => compareNames(a.row, b.row));
}
