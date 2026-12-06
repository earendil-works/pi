// The model picker's list (`model-picker.tsx`; Ramiz's model list in p3's max-roam): before anything is typed, the
// models grouped by model provider, the one in use first, then those whose model was chosen last on this device, then
// the rest nearest first; the models in a group by name. While searching, one list ranked by how well each model
// matches, among equal matches in the groups' order. The words are `search.ts`'s, the server's `SessionModels.list`
// rule. Plain TypeScript, so tests import it.

import type { ModelInfo, ProviderId, ProviderRows } from "./contract.ts";
import { providersPlugin } from "./plugin.ts";
import { searchWords } from "./search.ts";

/**
 * A model the picker lists: its model provider (the thing), the provider's name, the model, and `key`, its place among
 * the models of one `groupedModels` (its React key: two providers may offer one model id).
 */
export type ListedModel = {
	readonly key: number;
	readonly provider: ProviderId;
	readonly providerName: string;
	readonly info: ModelInfo;
};

/** One model provider's models, as the picker groups them. */
export type ModelGroup = {
	readonly provider: ProviderId;
	readonly providerName: string;
	readonly models: readonly ListedModel[];
};

/**
 * The groups before anything is typed: each provider of `rows` (nearest last, as the hooks answer them) with its models
 * by name, in `providerOrder`'s order; a provider offering no model is left out.
 */
export function groupedModels(
	rows: readonly ProviderRows[],
	recent: ReadonlyMap<ProviderId, number>,
	current: ProviderId | undefined,
): readonly ModelGroup[] {
	const groups: ModelGroup[] = [];
	let key = 0;
	for (const row of providerOrder(rows, recent, current)) {
		if (row.models.length === 0) continue;
		const models = row.models
			.slice()
			.sort(byName)
			.map((info) => ({ key: key++, provider: row.provider, providerName: row.providerName, info }));
		groups.push({ provider: row.provider, providerName: row.providerName, models });
	}
	return groups;
}

/**
 * The provider rows in the list's order: the one in use first, then by when one of their models was last chosen (the
 * most recent first), then those never chosen here nearest first (`rows` come nearest last).
 */
export function providerOrder(
	rows: readonly ProviderRows[],
	recent: ReadonlyMap<ProviderId, number>,
	current: ProviderId | undefined,
): readonly ProviderRows[] {
	const used = (row: ProviderRows): number =>
		row.provider === current ? Number.POSITIVE_INFINITY : (recent.get(row.provider) ?? Number.NEGATIVE_INFINITY);
	// Nearest first, then a stable sort by use keeps that order among the unused.
	return rows
		.slice()
		.reverse()
		.sort((a, b) => {
			const [x, y] = [used(a), used(b)];
			return x === y ? 0 : y > x ? 1 : -1;
		});
}

/** By name, the model's id breaking ties. */
function byName(a: ModelInfo, b: ModelInfo): number {
	return a.name.localeCompare(b.name) || a.model.localeCompare(b.model);
}

/** Whether `query` has a word to search for: a query of separators alone shows the groups. */
export function isSearch(query: string): boolean {
	return searchWords(query).length > 0;
}

/**
 * The models of `groups` that match `query`, best first: every word typed starts a word of the model's name, id or
 * provider ("opus 4" finds "Claude Opus 4.1"; letters are not matched apart from their words). Best: the name starting
 * with what is typed, word by word; then every word typed starting a word of the name; then one starting the
 * provider's name; then the rest (by the id). Among equal matches, the groups' order, then the name.
 */
export function rankedModels(groups: readonly ModelGroup[], query: string): readonly ListedModel[] {
	const typed = searchWords(query);
	const lastTyped = typed.length - 1;
	// Word by word, the last typed word a prefix: "claude-opus" and "opus  4" rank as "claude opus" and "opus 4" do.
	const nameStarts = (name: readonly string[]): boolean =>
		typed.every((word, at) => (at === lastTyped ? name[at]?.startsWith(word) : name[at] === word));
	const starts = (word: string, of: readonly string[]): boolean => of.some((each) => each.startsWith(word));
	const ranked: { readonly model: ListedModel; readonly rank: number; readonly place: number }[] = [];
	for (const [place, group] of groups.entries()) {
		const provider = searchWords(group.providerName);
		for (const model of group.models) {
			const name = searchWords(model.info.name);
			const id = searchWords(model.info.model);
			if (!typed.every((word) => starts(word, name) || starts(word, provider) || starts(word, id))) continue;
			const rank = nameStarts(name)
				? 0
				: typed.every((word) => starts(word, name))
					? 1
					: typed.some((word) => starts(word, provider))
						? 2
						: 3;
			ranked.push({ model, rank, place });
		}
	}
	return ranked
		.sort((a, b) => a.rank - b.rank || a.place - b.place || byName(a.model.info, b.model.info))
		.map((each) => each.model);
}

/**
 * Where the device keeps when a model of each provider was last chosen: provider → time (ms). localStorage is the
 * origin's, every plugin's, so the key is the plugin's own name.
 */
const RECENT = providersPlugin.id("recent-providers");

/** The page's localStorage, or `undefined` where the browser refuses it (a sandboxed frame). */
function storage(): Storage | undefined {
	try {
		return localStorage;
	} catch {
		return undefined;
	}
}

/** When a model of each provider was last chosen on this device. */
export function recentProviders(): ReadonlyMap<ProviderId, number> {
	const recent = new Map<ProviderId, number>();
	const raw = storage()?.getItem(RECENT);
	if (raw === null || raw === undefined) return recent;
	try {
		// The device's storage is a trust boundary: anything may be there.
		const parsed: unknown = JSON.parse(raw);
		if (parsed === null || typeof parsed !== "object") return recent;
		// The keys were written as provider ids by `usedProvider`; one that no longer names a provider matches none.
		for (const [provider, at] of Object.entries(parsed))
			if (typeof at === "number") recent.set(provider as ProviderId, at);
	} catch {
		// A broken entry is no record.
	}
	return recent;
}

/** Records that a model of `provider` was chosen now. */
export function usedProvider(provider: ProviderId): void {
	const recent = new Map(recentProviders());
	recent.set(provider, Date.now());
	try {
		storage()?.setItem(RECENT, JSON.stringify(Object.fromEntries(recent)));
	} catch {
		// Storage full or refused (a private window): the order stays as it was.
	}
}
