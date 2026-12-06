// The model picker's list (`model-pickers.tsx`; Max's Composer spec, "Model and thinking level"; Ramiz's f7dcfe8c3 in
// p3's max-roam, `model-list.ts`): before anything is typed, the models grouped by provider, the provider in use first,
// then the others by when they were last chosen on this device, the models in a group by name; while searching, one
// list, by how well each model matches, and among equal matches in the groups' order. Plain TypeScript, so tests
// import it.

import type { ModelId } from "@earendil-works/p4/v1";
import { transcriptPlugin } from "./plugin.ts";

/** A model in the picker: `value` is its picker value, `model` its model ID. */
export type ListedModel = {
	readonly value: string;
	readonly provider: string;
	readonly name: string;
	readonly model: ModelId;
};

/**
 * Where the device keeps when each provider's model was last chosen: provider → time (ms). localStorage is the
 * origin's, every plugin's, so the key starts with the plugin's name.
 */
const RECENT = transcriptPlugin.id("model-providers");

function storage(): Storage | undefined {
	try {
		return localStorage;
	} catch {
		return undefined;
	}
}

/** When each provider's model was last chosen on this device. */
export function recentProviders(): ReadonlyMap<string, number> {
	const raw = storage()?.getItem(RECENT);
	const recent = new Map<string, number>();
	if (!raw) return recent;
	try {
		const parsed: unknown = JSON.parse(raw);
		if (parsed && typeof parsed === "object") {
			for (const [provider, at] of Object.entries(parsed)) if (typeof at === "number") recent.set(provider, at);
		}
	} catch {
		// A broken entry is no record.
	}
	return recent;
}

/** Records that a model of `provider` was chosen now; called once the server took the choice. */
export function usedProvider(provider: string): void {
	const recent = new Map(recentProviders());
	recent.set(provider, Date.now());
	try {
		storage()?.setItem(RECENT, JSON.stringify(Object.fromEntries(recent)));
	} catch {
		// Storage full or refused (a private window): the order stays as it was.
	}
}

/**
 * The providers in the list's order: the one in use first, then by when they were last chosen (the most recent
 * first), then those never chosen here by name.
 */
export function providerOrder(
	providers: Iterable<string>,
	recent: ReadonlyMap<string, number>,
	current: string | undefined,
): readonly string[] {
	const used = (provider: string): number =>
		provider === current ? Number.POSITIVE_INFINITY : (recent.get(provider) ?? Number.NEGATIVE_INFINITY);
	return [...new Set(providers)].sort((a, b) => used(b) - used(a) || a.localeCompare(b));
}

const byName = (a: ListedModel, b: ListedModel): number =>
	a.name.localeCompare(b.name) || a.value.localeCompare(b.value);

/**
 * The groups before anything is typed: each provider's models by name, the providers in `order`. The models are
 * bucketed by provider in one pass (p4; Astra, round 2: p3 filtered the whole list once per provider).
 */
export function groupedModels(
	models: readonly ListedModel[],
	order: readonly string[],
): readonly { readonly provider: string; readonly models: readonly ListedModel[] }[] {
	const byProvider = new Map<string, ListedModel[]>();
	for (const model of models) {
		const provider = model.provider;
		const bucket = byProvider.get(provider);
		if (bucket === undefined) byProvider.set(provider, [model]);
		else bucket.push(model);
	}
	return order.flatMap((provider) => {
		const bucket = byProvider.get(provider);
		return bucket === undefined ? [] : [{ provider, models: bucket.sort(byName) }];
	});
}

/** Text as it is compared: lower case, without accents. */
const plain = (text: string): string =>
	text
		.normalize("NFD")
		.replace(/\p{Diacritic}/gu, "")
		.toLowerCase();

/**
 * The words of a name, an ID or a provider: runs of letters and digits, with a dot only between two digits ("4.1" is
 * one word, "Z.ai" two, "Llama 3.1 (free)" has the word "free", `claude-opus-4-1` the word "opus").
 */
const words = (text: string): readonly string[] =>
	plain(text)
		.split(/[^\p{L}\p{N}.]+|(?<!\p{N})\.|\.(?!\p{N})/u)
		.filter(Boolean);

/** Whether `query` has a word to search for: a query of separators alone shows the groups. */
export function isSearch(query: string): boolean {
	return words(query).length > 0;
}

/**
 * The models that match `query`, best first: every word typed starts a word of the model's name, ID or provider
 * ("opus 4" finds "Claude Opus 4.1"; letters are not matched apart from their words). Best: the name starting with
 * what is typed; then every word typed starting a word of the name; then one starting the provider; then the rest
 * (by the ID). Among equal matches, the groups' order (`order`), then the name.
 */
export function searchedModels(
	models: readonly ListedModel[],
	query: string,
	order: readonly string[],
): readonly ListedModel[] {
	const typed = words(query);
	if (typed.length === 0) return models;
	const lastTyped = typed.length - 1;
	// Rank 0 compares word by word (the last typed word as a prefix), so "claude-opus" and "opus  4" rank as
	// "claude opus" and "opus 4" do.
	const nameStarts = (name: readonly string[]): boolean =>
		typed.every((word, at) => (at === lastTyped ? name[at]?.startsWith(word) : name[at] === word));
	const starts = (word: string, of: readonly string[]): boolean => of.some((each) => each.startsWith(word));
	const rank = (model: ListedModel): number | undefined => {
		const name = words(model.name);
		const provider = words(model.provider);
		const id = words(model.model);
		if (!typed.every((word) => starts(word, name) || starts(word, provider) || starts(word, id))) return undefined;
		if (nameStarts(name)) return 0;
		if (typed.every((word) => starts(word, name))) return 1;
		if (typed.some((word) => starts(word, provider))) return 2;
		return 3;
	};
	const place = (provider: string): number => {
		const at = order.indexOf(provider);
		return at === -1 ? order.length : at;
	};
	return models
		.map((model) => ({ model, rank: rank(model) }))
		.filter((each): each is { model: ListedModel; rank: number } => each.rank !== undefined)
		.sort((a, b) => a.rank - b.rank || place(a.model.provider) - place(b.model.provider) || byName(a.model, b.model))
		.map((each) => each.model);
}
