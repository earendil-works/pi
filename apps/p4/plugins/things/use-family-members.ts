// A family's members on the page (target §7, §14): `useFamilyMembers(Kind)`, what the add dialog lists. The server's
// installed members (`ThingKindsView`), each with the page part of the plugin the server installed it from, of the
// server's declaration (its title, icon and make step; none, or another declaration's: a generic look), then each
// member only a page part names (`installed: false`: no make offers it). Every row carries its member's plugin and its
// own default ticks, which the add dialog groups by and previews; all from the registries, no read of its own.

import type { MessageData } from "@earendil-works/p4/v1";
import { useHold, useRegistry, useWatch } from "@earendil-works/p4/v1/web";
import { type ComponentType, useMemo } from "react";
import { FamilyMemberRegistries, type FamilyPartsTable, type RowData, rowData } from "./family.ts";
import { partOf } from "./family-parts.ts";
import type { MakeProps } from "./hooks.ts";
import { type KindView, ThingKindsView } from "./kinds-view.ts";

/** A family member as the page lists it (see the file's head). */
export type FamilyMemberListing = RowData & {
	readonly familyMember: string;
	readonly plugin: string;
	readonly installed: boolean;
	readonly title?: MessageData;
	readonly Icon?: ComponentType;
	readonly Make?: ComponentType<MakeProps<unknown>>;
};

/** What a family member's page part brings the listing (a family's page parts have at least these, optional). */
type PagePart = Pick<FamilyMemberListing, "title" | "Icon" | "Make">;

/** Family `Kind`'s members on the page, live: `undefined` while the kinds' data loads. */
export function useFamilyMembers(Kind: { readonly name: string }): readonly FamilyMemberListing[] | undefined {
	const kinds = useWatch(useHold(ThingKindsView, {})?.kinds);
	const parts = useRegistry(FamilyMemberRegistries.page);
	// Made again only when the kinds' data or the page's parts change (each a new object then).
	return useMemo(
		() => (kinds === undefined || parts === undefined ? undefined : listingOf(kinds[Kind.name], parts, Kind.name)),
		[kinds, parts, Kind.name],
	);
}

/**
 * The page's rows of family `family` (its data `kind` from the server, `undefined` while no plugin registers it; the
 * page's parts `parts`): what `useFamilyMembers` answers.
 */
export function listingOf(kind: KindView | undefined, parts: FamilyPartsTable, family: string): FamilyMemberListing[] {
	const rows: FamilyMemberListing[] = [];
	const installed = new Set<string>();
	const byMember = parts.get(family);
	for (const { familyMember, plugin, fingerprint, ...data } of kind?.familyMembers ?? []) {
		installed.add(familyMember);
		// A family's page parts are its members' `page(...)` parts: at least a title, an icon and a make step. The part
		// is the one of the plugin the server installed the member from, of its declaration (`family-parts.ts`): a page
		// whose code is another declaration's shows the generic look, no make step that the server would refuse.
		const entry = byMember?.get(familyMember)?.get(plugin);
		const part = partOf(entry, { version: data.version, fingerprint }) as PagePart | undefined;
		rows.push({ familyMember, plugin, installed: true, ...data, ...lookOf(part) });
	}
	for (const [familyMember, byPlugin] of byMember ?? []) {
		if (installed.has(familyMember)) continue;
		// Not installed: the first page part by plugin name names it (no server choice to follow).
		const [plugin, entry] = [...byPlugin].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))[0]!;
		rows.push({
			familyMember,
			plugin,
			installed: false,
			...rowData(entry.data),
			...lookOf(entry.part as PagePart),
		});
	}
	return rows;
}

/** A page part's title, icon and make step (each only when it has one). */
function lookOf(part: PagePart | undefined): PagePart {
	if (part === undefined) return {};
	const { title, Icon, Make } = part;
	return {
		...(title === undefined ? {} : { title }),
		...(Icon === undefined ? {} : { Icon }),
		...(Make === undefined ? {} : { Make }),
	};
}
