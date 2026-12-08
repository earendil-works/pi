// What "+ New" offers (target §18): the kinds `makes` offers the reader here, Recommended here first (`Recommended`, in
// its order), then More: Places (workspace kinds) and Things apart, things grouped by the interface they implement
// (the owner's heading, interfaces by name) before the kinds implementing none; inside a part by title, each row naming
// its plugin. An `override` kind reads "Override here" where one from above applies here, and carries that one for its
// make form's prefill. Filtered on the page by the search field's words (each
// starting a word of the folded title), Recommended and More alike. Pure: the sheet hands it titles already in the
// reader's language.

import type { KindName, PluginName, ThingId } from "@earendil-works/p4/v1";
import { NO_KIND } from "./contract.ts";
import { foldName, matches, wordsOf } from "./fold.ts";
import type { KindView, WorkspaceKindView } from "./kinds-view.ts";
import type { ThingListRow } from "./lists.ts";
import { overrideStateOf } from "./override-state.ts";

/**
 * One kind offered: a thing kind or a workspace kind (`makes`, as the server's kinds view says: what the make calls), its
 * name, plugin, the interface it implements (`""`: none), its title, the thing it overrides (an `override` kind's one
 * from above in effect here: its form's prefill) and whether one from above applies here (the row reads "Override
 * here").
 */
export type Offer = {
	readonly makes: "thing" | "workspace";
	readonly kind: KindName;
	readonly plugin: PluginName;
	readonly implements: KindName;
	readonly title: string;
	readonly overrides: ThingId | undefined;
	readonly overriding: boolean;
};

/** More's things: an interface's kinds under its heading, or the kinds implementing none. */
export type OfferGroup =
	| { readonly kind: "interface"; readonly name: KindName; readonly offers: readonly Offer[] }
	| { readonly kind: "none"; readonly offers: readonly Offer[] };

/** What the sheet lists: Recommended here, then More's places and things. */
export type Offered = {
	readonly recommended: readonly Offer[];
	readonly places: readonly Offer[];
	readonly things: readonly OfferGroup[];
};

/** The kinds view's records the offers read: each kind's and workspace kind's data, by name. */
export type KindsRead = {
	readonly kinds: Readonly<Record<string, KindView>>;
	readonly workspaceKinds: Readonly<Record<string, WorkspaceKindView>>;
};

/**
 * What the place's things list says of the override kinds: its rows (nearest last; none held while `makes` holds no
 * override kind), or unknown (the list refused): an override kind is then not offered, never offered as if nothing
 * applied above.
 */
export type Above = { readonly kind: "rows"; readonly rows: readonly ThingListRow[] } | { readonly kind: "unknown" };

/**
 * `makes` as offers, narrowed to `wanted` (a kind's or an interface's name; `undefined`: all), each titled by `titleOf`,
 * an override kind with what it overrides as `above` says. A kind not in the kinds view yet (it is a moment behind
 * `makes`) is left out until it is.
 */
export function offersFrom(
	makes: readonly KindName[],
	read: KindsRead,
	wanted: KindName | undefined,
	above: Above,
	titleOf: (kind: KindName) => string,
): readonly Offer[] {
	return makes.flatMap((name): Offer[] => {
		const kind = read.kinds[name];
		const workspaceKind = read.workspaceKinds[name];
		const face = kind?.implements ?? NO_KIND;
		if (wanted !== undefined && wanted !== name && wanted !== face) return [];
		const offer = { kind: name, implements: face, title: titleOf(name), overrides: undefined, overriding: false };
		if (workspaceKind !== undefined) return [{ ...offer, makes: "workspace", plugin: workspaceKind.plugin }];
		if (kind === undefined) return [];
		if (!kind.override) return [{ ...offer, makes: "thing", plugin: kind.plugin }];
		if (above.kind === "unknown") return [];
		const state = overrideStateOf(above.rows, name, makes, NO_ACTIONS);
		return [
			{
				...offer,
				makes: "thing",
				plugin: kind.plugin,
				overrides: state.overrides,
				overriding: state.inEffect !== undefined,
			},
		];
	});
}

/** What `overrideStateOf` needs of the reader's actions here: none are read for an offer. */
const NO_ACTIONS = { move: false, hide: false };

/**
 * What the sheet shows for `query`: the offers `recommended` names, in its order, then every offer as More (places,
 * then things by interface, then the rest), each part by title; only offers whose title matches `query`.
 */
export function offersOf(offers: readonly Offer[], recommended: readonly KindName[], query: string): Offered {
	const words = wordsOf(query);
	// Each title folded once, not per comparison.
	const shown = offers
		.filter((offer) => matches(offer.title, words))
		.map((offer) => ({ offer, key: foldName(offer.title) }))
		.sort((a, b) => compare(a.key, b.key))
		.map(({ offer }) => offer);
	const byKind = new Map(shown.map((offer) => [offer.kind, offer]));
	const byInterface = new Map<KindName, Offer[]>();
	const places: Offer[] = [];
	const alone: Offer[] = [];
	for (const offer of shown) {
		if (offer.makes === "workspace") places.push(offer);
		else if (offer.implements === "") alone.push(offer);
		else appended(byInterface, offer.implements, offer);
	}
	const interfaces = [...byInterface].sort(([a], [b]) => compare(a, b));
	return {
		recommended: recommended.flatMap((kind) => byKind.get(kind) ?? []),
		places,
		things: [
			...interfaces.map(([name, group]): OfferGroup => ({ kind: "interface", name, offers: group })),
			...(alone.length === 0 ? [] : [{ kind: "none", offers: alone } as const]),
		],
	};
}

/** Appends `offer` to `groups`' own array for `key` (made at its first offer): one push, no copy per insertion. */
function appended(groups: Map<KindName, Offer[]>, key: KindName, offer: Offer): void {
	const group = groups.get(key);
	if (group === undefined) groups.set(key, [offer]);
	else group.push(offer);
}

/** Code-unit order (names). */
function compare(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}
