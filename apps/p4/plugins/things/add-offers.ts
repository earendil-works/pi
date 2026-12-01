// What the add dialog offers (target §18, decision 61 as interfaces amended it): the kinds `makes` offers, grouped by
// the interface they implement (the owner's heading), then by plugin (its title) inside a group, kinds implementing
// none grouped by plugin, a plugin with one entry a plain row; filtered on the page by the search field's words (each
// starting a word of the folded title); and the kind's default ticks per party, in words, with what an unticked party
// sends (`without: { <party>: "all" }`). Pure: the dialog hands it titles already in the reader's language.

/**
 * One kind offered: a thing kind or a workspace kind (`of`, as the server's kinds view says: what the make calls), its
 * name, plugin, the interface it implements (`""`: none) and its title.
 */
export type Offer = {
	readonly of: "thing" | "workspace";
	readonly kind: string;
	readonly plugin: string;
	readonly implements: string;
	readonly title: string;
};

/** A plugin's offers in a group: a heading over them, or (one offer) a plain row. */
export type PluginOffers = { readonly plugin: string; readonly heading: boolean; readonly offers: readonly Offer[] };

/** The offers grouped: an interface's group of plugins, or a plugin of kinds implementing none. */
export type OfferGroup =
	| { readonly kind: "interface"; readonly name: string; readonly plugins: readonly PluginOffers[] }
	| { readonly kind: "plugin"; readonly plugins: PluginOffers };

/** `offers` whose title matches `query`, grouped: interface groups first (by name), then plugins (by name). */
export function groupOffers(offers: readonly Offer[], query: string): readonly OfferGroup[] {
	const words = wordsOf(query);
	const shown = offers.filter((offer) => matches(offer.title, words));
	const byInterface = new Map<string, Offer[]>();
	const alone: Offer[] = [];
	for (const offer of shown) {
		if (offer.implements === "") alone.push(offer);
		else appended(byInterface, offer.implements, offer);
	}
	const interfaces = [...byInterface].sort(([a], [b]) => compare(a, b));
	return [
		...interfaces.map(([name, group]): OfferGroup => ({ kind: "interface", name, plugins: byPlugin(group) })),
		...byPlugin(alone).map((plugins): OfferGroup => ({ kind: "plugin", plugins })),
	];
}

/** `offers` by plugin (by name), each plugin's by title; one offer is a plain row. */
function byPlugin(offers: readonly Offer[]): PluginOffers[] {
	const plugins = new Map<string, Offer[]>();
	for (const offer of offers) appended(plugins, offer.plugin, offer);
	return [...plugins]
		.sort(([a], [b]) => compare(a, b))
		.map(([plugin, own]) => ({
			plugin,
			heading: own.length > 1,
			// `own` is this call's array: sorted in place, once.
			offers: own.sort((a, b) => compare(fold(a.title), fold(b.title))),
		}));
}

/** Appends `offer` to `groups`' own array for `key` (made at its first offer): one push, no copy per insertion. */
function appended(groups: Map<string, Offer[]>, key: string, offer: Offer): void {
	const group = groups.get(key);
	if (group === undefined) groups.set(key, [offer]);
	else group.push(offer);
}

/** Whether every word of the query starts a word of `title` (both folded); no words: every title. */
export function matches(title: string, words: readonly string[]): boolean {
	if (words.length === 0) return true;
	const own = wordsOf(title);
	return words.every((word) => own.some((each) => each.startsWith(word)));
}

/** The folded words of `text`: runs of letters and digits, case and accents dropped (as the server's lists fold). */
export function wordsOf(text: string): string[] {
	return fold(text).match(/[\p{L}\p{N}]+/gu) ?? [];
}

/** `text` folded: decomposed, its marks dropped, lower case. */
function fold(text: string): string {
	return text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
}

/** Code-unit order (names). */
function compare(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

/** A party a kind's default ticks name, as the dialog previews it. */
export type DefaultParty = "everyone" | "agents";

/** The default ticks a kind gives `everyone` and `agents`, with each tick's label: only parties given any. */
export function defaultsOf(
	defaultTicks: { readonly everyone?: readonly string[]; readonly agents?: readonly string[] },
	label: (tick: string) => string,
): readonly { readonly party: DefaultParty; readonly ticks: readonly string[] }[] {
	return (["everyone", "agents"] as const).flatMap((party) => {
		const ticks = defaultTicks[party] ?? [];
		return ticks.length === 0 ? [] : [{ party, ticks: ticks.map(label) }];
	});
}

/** What a make or link sends for the parties left unticked: none of their default ticks. */
export function withoutOf(unticked: ReadonlySet<DefaultParty>): { everyone?: "all"; agents?: "all" } | undefined {
	if (unticked.size === 0) return undefined;
	return Object.fromEntries([...unticked].map((party) => [party, "all"]));
}

/** `labels` in words: "Read", "Read and Write", "Read, Write and Edit". */
export function listed(labels: readonly string[], and: string): string {
	if (labels.length <= 1) return labels.join("");
	return `${labels.slice(0, -1).join(", ")}${and}${labels.at(-1)}`;
}
