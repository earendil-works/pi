// Plugins' titles and descriptions in other languages (`PluginTexts`): what a translation plugin gives, its index on the
// page, and a plugin's words of it for one language. No component: a Node test reads it on a host of its own.

import type { ComposeContext, RegistryTable } from "@earendil-works/pi-roam/v1";
import { thingsPlugin } from "./plugin.ts";

/** Other languages' titles and descriptions of plugins, by plugin name, for one locale: what a translation plugin gives. */
export type PluginTextsEntry = {
	readonly locale: string;
	readonly plugins: Readonly<Record<string, { readonly title?: string; readonly description?: string }>>;
};

/** A plugin's words in one language: its title and description, each where the language has it. */
type PluginWordsIn = { readonly title?: string; readonly description?: string };

/** The plugins' words by canonical locale, then by plugin name. */
export type PluginTextsIndex = ReadonlyMap<string, ReadonlyMap<string, PluginWordsIn>>;

/**
 * Other languages' titles and descriptions of plugins (`PluginTextsEntry`): by canonical locale then name; of two for
 * one plugin and locale the first by plugin wins and the other is reported. Served on the page by the things layer.
 */
export const PluginTexts = thingsPlugin.registry<readonly PluginTextsEntry[], PluginTextsIndex>("plugin-texts", {
	version: 1,
});

/** `PluginTexts`' index of `table` (see `PluginTexts`): a locale that is no language tag reported and left out. */
export function composePluginTexts(
	table: RegistryTable<readonly PluginTextsEntry[]>,
	{ report }: ComposeContext,
): PluginTextsIndex {
	const index = new Map<string, Map<string, PluginWordsIn>>();
	const takenBy = new Map<string, string>();
	for (const { value, plugin } of table) {
		for (const entry of value) {
			const locale = canonical(entry.locale);
			if (locale === undefined) {
				report({ message: `plugin texts: "${entry.locale}" is no locale`, plugins: [plugin] });
				continue;
			}
			let byName = index.get(locale);
			if (byName === undefined) {
				byName = new Map();
				index.set(locale, byName);
			}
			for (const [name, words] of Object.entries(entry.plugins)) {
				const key = `${locale}\0${name}`;
				const taken = takenBy.get(key);
				if (taken !== undefined) {
					report({ message: `plugin texts: ${name} in ${locale} is contributed twice`, plugins: [taken, plugin] });
					continue;
				}
				takenBy.set(key, plugin);
				byName.set(name, words);
			}
		}
	}
	return index;
}

/** `locale` canonical (`pt-br` is `pt-BR`), or `undefined` when it is no language tag. */
function canonical(locale: string): string | undefined {
	try {
		return Intl.getCanonicalLocales(locale)[0];
	} catch {
		return undefined;
	}
}

/** Each plugin's words of `texts` in `locale`, else in its base language (`de` for `de-AT`); none where neither has them. */
export function wordsIn(
	texts: PluginTextsIndex | undefined,
	locale: string | undefined,
): (name: string) => {
	readonly title: string | undefined;
	readonly description: string | undefined;
} {
	const languages =
		texts === undefined || locale === undefined
			? []
			: [texts.get(locale), texts.get(locale.split("-")[0]!)].filter((each) => each !== undefined);
	return (name) => {
		const found = languages.map((byName) => byName.get(name));
		return {
			title: found.find((words) => words?.title !== undefined)?.title,
			description: found.find((words) => words?.description !== undefined)?.description,
		};
	};
}
