// What "+ New" offers (target §18): the kinds `makes` offers the reader here, Recommended here first (`Recommended`, in
// its order), then More: Places (workspace kinds) and Things apart, each by title, leaving out what Recommended shows
// (each kind once). In Things an interface implemented by more than one offered kind is one row, named by its heading
// ("Model provider"), its kinds picked in a second step; every other kind is its own row, naming its plugin. An
// `override` kind reads "Override here" where one from above applies here, and carries that one for its make form's
// prefill. Where the place's workspace kind folds configuration (`workspacePage`'s `configuration`), the folded kinds
// the sheet names leave Things for Configuration, a part of their own after it (an interface's row there where every
// kind of it is folded); Recommended wins over the fold, and a search ignores it: a folded kind matching shows in
// Things, marked (`isFolded`). Filtered on the page by the search field's words (each starting a word of the folded
// title), Recommended and More alike: with words, a kind matching by its own title is its own row, an interface's row
// shows where its heading matches. Pure: the sheet hands it titles already in the reader's language.

import type { KindName, PluginName, ThingId } from "@earendil-works/p4/v1";
import {
	foldName,
	type KindView,
	matches,
	NO_KIND,
	type ThingListRow,
	type WorkspaceKindView,
	wordsOf,
} from "@earendil-works/p4/v1";
import { overrideStateOf } from "@earendil-works/p4/v1/web";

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

/**
 * A row of More's things: one kind, or an interface implemented by more than one offered kind (`title`: its heading),
 * whose kinds (by title) a second step lists.
 */
export type ThingChoice =
	| { readonly kind: "offer"; readonly offer: Offer }
	| { readonly kind: "interface"; readonly name: KindName; readonly title: string; readonly offers: readonly Offer[] };

/** What the sheet lists: Recommended here, then More's places and things, then the folded configuration kinds. */
export type Offered = {
	readonly recommended: readonly Offer[];
	readonly places: readonly Offer[];
	readonly things: readonly ThingChoice[];
	readonly configuration: readonly ThingChoice[];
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
 * What the sheet shows for `query`: the offers `recommended` names, in its order, then More: the places, then the
 * things, then the configuration kinds `folded` names (see the file's head), each part by title; `interfaceTitle` names
 * an interface's row (its heading), and without it (a sheet narrowed to one kind or interface) every kind is its own
 * row.
 */
export function offersOf(
	offers: readonly Offer[],
	recommended: readonly KindName[],
	folded: ReadonlySet<KindName>,
	query: string,
	interfaceTitle: ((name: KindName) => string) | undefined,
): Offered {
	const words = wordsOf(query);
	// Each title folded once, not per comparison.
	const sorted = offers
		.map((offer) => ({ offer, key: foldName(offer.title) }))
		.sort((a, b) => compare(a.key, b.key))
		.map(({ offer }) => offer);
	const matching = sorted.filter((offer) => matches(offer.title, words));
	const byKind = new Map(matching.map((offer) => [offer.kind, offer]));
	// What Recommended shows, More leaves out: each kind shows once.
	const inRecommended = new Set(recommended.filter((kind) => byKind.has(kind)));
	const shown = matching.filter((offer) => !inRecommended.has(offer.kind));
	// Every offered kind of an interface, the search aside: the interface's row and its step list them all.
	const byInterface = new Map<KindName, Offer[]>();
	const things: { readonly choice: ThingChoice; readonly key: string }[] = [];
	if (interfaceTitle !== undefined) {
		for (const offer of sorted)
			if (offer.makes === "thing" && offer.implements !== "" && !inRecommended.has(offer.kind))
				appended(byInterface, offer.implements, offer);
		for (const [name, group] of byInterface) {
			const title = interfaceTitle(name);
			if (group.length > 1 && matches(title, words))
				things.push({ choice: { kind: "interface", name, title, offers: group }, key: foldName(title) });
		}
	}
	const grouped = (offer: Offer) => (byInterface.get(offer.implements)?.length ?? 0) > 1;
	for (const offer of shown)
		if (offer.makes === "thing" && (words.length > 0 || !grouped(offer)))
			things.push({ choice: { kind: "offer", offer }, key: foldName(offer.title) });
	const choices = things.sort((a, b) => compare(a.key, b.key)).map(({ choice }) => choice);
	// A search shows every match in Things: a folded kind found by name is no longer out of the way.
	const folding = words.length === 0 && folded.size > 0;
	return {
		recommended: recommended.flatMap((kind) => byKind.get(kind) ?? []),
		places: shown.filter((offer) => offer.makes === "workspace"),
		things: folding ? choices.filter((choice) => !isFolded(choice, folded)) : choices,
		configuration: folding ? choices.filter((choice) => isFolded(choice, folded)) : NO_CHOICES,
	};
}

/** No Configuration part: nothing folded here, or a search. */
const NO_CHOICES: readonly ThingChoice[] = [];

/**
 * The kinds an interface's step lists: the offered thing kinds implementing `name` that `recommended` doesn't show, by
 * title (as `offersOf` counts them for the interface's row, read again from the offers as they are now).
 */
export function interfaceOffers(
	offers: readonly Offer[],
	recommended: readonly KindName[],
	name: KindName,
): readonly Offer[] {
	return offers
		.filter((offer) => offer.makes === "thing" && offer.implements === name && !recommended.includes(offer.kind))
		.map((offer) => ({ offer, key: foldName(offer.title) }))
		.sort((a, b) => compare(a.key, b.key))
		.map(({ offer }) => offer);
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

/** Whether `choice` is folded configuration: its kind in `folded`, or, for an interface's row, every kind of it. */
export function isFolded(choice: ThingChoice, folded: ReadonlySet<KindName>): boolean {
	return choice.kind === "offer"
		? folded.has(choice.offer.kind)
		: choice.offers.every((offer) => folded.has(offer.kind));
}
