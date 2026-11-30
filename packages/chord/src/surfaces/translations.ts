// Languages as contributions (decision "Messages and languages in the app kit" (2), refined in the build): the
// `Translations` registry, served on the server, pages and terminals by the kit. A contribution is a list of catalogs,
// `{ namespace, locale, messages, override? }`: a plugin contributes its own catalogs (`t.translations`) from each
// facet that renders, a translation plugin its catalogs for other plugins. The composed index has one catalog per
// namespace and locale: the first by plugin name wins and the other is reported, except that `override: true` wins over
// a catalog without it. Each namespace's own catalogs (those of the contribution whose first catalog `defineMessages`
// marks: it defines the keys) are kept apart too, so a message of any namespace renders as its plugin's `t` renders it
// (ERNDL-1320). Registries are per host, so catalogs (they hold functions) never cross links.

import type { Principal } from "../data/index.ts";
import { defineFacet, type Facet } from "../host/index.ts";
import {
	type ComposeContext,
	defineRegistry,
	type Registry,
	type RegistryTable,
	type TableItem,
} from "../registries/index.ts";
import type { Catalog } from "./messages.ts";

/** One catalog: the messages of `namespace` in `locale`; `override: true` replaces the plugin's own for that locale. */
export type Translation = {
	readonly namespace: string;
	readonly locale: string;
	/** Partial allowed: a missing key falls back (the locale's base, then the namespace's first catalog). */
	readonly messages: Catalog;
	readonly override?: true;
	/** The namespace's first catalog, which defines its keys: `defineMessages` marks its own; a translation never does. */
	readonly first?: true;
};

/**
 * The composed catalogs: the one used per namespace and canonical locale, with its plugin; each namespace's own
 * catalogs; every locale offered.
 */
export type TranslationIndex = {
	readonly catalogs: ReadonlyMap<string, ReadonlyMap<string, TableItem<Translation>>>;
	/** Each namespace's own catalogs: what its plugin's `t` falls back to, the host's catalogs lacking a key. */
	readonly own: ReadonlyMap<string, OwnCatalogs>;
	/** Every locale some catalog offers, canonical (`pt-BR`), sorted. */
	readonly locales: readonly string[];
};

/**
 * A namespace's own catalogs: the contribution's catalogs of the namespace whose first one is marked `first: true` (a
 * plugin's `t.translations`), by canonical locale, and that first catalog, which defines the keys.
 */
export type OwnCatalogs = {
	readonly plugin: string;
	readonly first: Catalog;
	readonly locales: ReadonlyMap<string, Catalog>;
};

/** The catalogs plugins contribute, a list per contributor; served on the server, pages and terminals by the kit. */
export const Translations: Registry<readonly Translation[], TranslationIndex> = defineRegistry<
	readonly Translation[],
	TranslationIndex
>("chord.translations", { version: 1 });

/** No catalogs: what a host's language has before its `Translations` value arrives. */
export const NO_TRANSLATIONS: TranslationIndex = { catalogs: new Map(), own: new Map(), locales: [] };

/** The kit's facet serving `Translations` on a host. */
export function translationsFacet<P extends Principal>(): Facet<P> {
	return defineFacet<P>((host) => host.serve(Translations, { compose: composeTranslations }));
}

/**
 * The index of `table`: per namespace and locale the winning catalog, per namespace its first catalog (the first by
 * plugin name); conflicts and invalid locales reported.
 */
export function composeTranslations(
	table: RegistryTable<readonly Translation[]>,
	{ report }: ComposeContext,
): TranslationIndex {
	const catalogs = new Map<string, Map<string, TableItem<Translation>>>();
	const own = new Map<string, OwnCatalogs>();
	const locales = new Set<string>();
	for (const { value, plugin } of table) {
		for (const translation of value) {
			const locale = canonicalLocale(translation.locale);
			if (locale === undefined) {
				report({ message: `"${translation.locale}" is no locale (${translation.namespace})`, plugins: [plugin] });
				continue;
			}
			locales.add(locale);
			if (translation.first === true) keepOwn(own, translation, value, plugin, report);
			let byLocale = catalogs.get(translation.namespace);
			if (byLocale === undefined) {
				byLocale = new Map();
				catalogs.set(translation.namespace, byLocale);
			}
			const taken = byLocale.get(locale);
			if (taken === undefined || (translation.override === true && taken.value.override !== true)) {
				byLocale.set(locale, { value: translation, plugin });
			} else if ((translation.override === true) === (taken.value.override === true)) {
				report({
					message: `${translation.namespace} in ${locale} is contributed twice`,
					plugins: [taken.plugin, plugin],
				});
			}
		}
	}
	return { catalogs, own, locales: [...locales].sort() };
}

/**
 * Keeps the catalogs of `first`'s namespace in `contribution` (its plugin's) as the namespace's own, unless a plugin
 * earlier by name marked a first catalog of it (then reported).
 */
function keepOwn(
	own: Map<string, OwnCatalogs>,
	first: Translation,
	contribution: readonly Translation[],
	plugin: string,
	report: ComposeContext["report"],
): void {
	const taken = own.get(first.namespace);
	if (taken !== undefined) {
		report({ message: `${first.namespace}'s first catalog is contributed twice`, plugins: [taken.plugin, plugin] });
		return;
	}
	const locales = new Map<string, Catalog>();
	for (const { namespace, locale, messages } of contribution) {
		// An invalid locale is reported where the contribution is composed; here it is left out.
		const canonical = namespace === first.namespace ? canonicalLocale(locale) : undefined;
		if (canonical !== undefined) locales.set(canonical, messages);
	}
	own.set(first.namespace, { plugin, first: first.messages, locales });
}

/** `locale` canonical (`pt-br` is `pt-BR`), or `undefined` when it is no language tag. */
export function canonicalLocale(locale: string): string | undefined {
	try {
		return Intl.getCanonicalLocales(locale)[0];
	} catch {
		return undefined;
	}
}
