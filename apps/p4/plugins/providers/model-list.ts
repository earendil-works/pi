// The model picker's list (`model-picker.tsx`; Ramiz's model list in p3's max-roam): before anything is typed, the
// models grouped by model provider, the one in use first, then those whose model was chosen last on this device, then
// the rest nearest first; the models in a group by name. While searching, one list ranked by how well each model
// matches, among equal matches in the groups' order. The search text and the match are `search.ts`'s, the server's
// `SessionModels.list` rule, folded once per change of the rows. Plain TypeScript, so tests import it.

import type { ModelInfo, ProviderId, ProviderRows } from "./contract.ts";
import { providersPlugin } from "./plugin.ts";
import { matchScore, searchText } from "./search.ts";

/**
 * A model the picker lists: its model provider (the thing), the provider's name, the model, its search text as
 * `searchText` folds it, and `key`, its place among the models of one `listedProviders` (its React key: two
 * providers may offer one model id).
 */
export type ListedModel = {
	readonly key: number;
	readonly provider: ProviderId;
	readonly providerName: string;
	readonly info: ModelInfo;
	readonly text: string;
};

/** One model provider's models as the picker lists them, by name. */
export type ModelGroup = {
	readonly provider: ProviderId;
	readonly providerName: string;
	readonly models: readonly ListedModel[];
};

/**
 * The providers of `rows` (nearest last, as the hooks answer them) as the picker lists them, in the rows' order: each
 * model's search text folded once per change of the rows, never per keystroke; a provider offering no model left out.
 */
export function listedProviders(rows: readonly ProviderRows[]): readonly ModelGroup[] {
	const groups: ModelGroup[] = [];
	let key = 0;
	for (const row of rows) {
		if (row.models.length === 0) continue;
		const { provider, providerName } = row;
		const models = row.models
			.slice()
			.sort(byName)
			.map((info) => ({
				key: key++,
				provider,
				providerName,
				info,
				text: searchText(info, providerName),
			}));
		groups.push({ provider, providerName, models });
	}
	return groups;
}

/** By name, the model's id breaking ties. */
function byName(a: ModelInfo, b: ModelInfo): number {
	return a.name.localeCompare(b.name) || a.model.localeCompare(b.model);
}

/**
 * The groups before anything is typed, in the list's order: the provider in use first, then by when one of their models
 * was last chosen (the most recent first), then those never chosen here nearest first (`listed` comes nearest last).
 */
export function groupedModels(
	listed: readonly ModelGroup[],
	recent: ReadonlyMap<ProviderId, number>,
	current: ProviderId | undefined,
): readonly ModelGroup[] {
	const used = (group: ModelGroup): number =>
		group.provider === current ? Number.POSITIVE_INFINITY : (recent.get(group.provider) ?? Number.NEGATIVE_INFINITY);
	// Nearest first, then a stable sort by use keeps that order among the unused.
	return listed
		.slice()
		.reverse()
		.sort((a, b) => {
			const [x, y] = [used(a), used(b)];
			return x === y ? 0 : y > x ? 1 : -1;
		});
}

/**
 * The models of `groups` that match the tokens `typed` (folded by `searchTokens`), best first by `search.ts`'s score
 * ("opus55" finds "Claude Opus 5.5"; a name matching ranks above an id or a provider, as the name leads the search
 * text). Among equal scores, the groups' order, then the name: the order the groups are walked in, kept by a stable
 * sort.
 */
export function rankedModels(groups: readonly ModelGroup[], typed: readonly string[]): readonly ListedModel[] {
	const found: { readonly model: ListedModel; readonly score: number }[] = [];
	for (const group of groups) {
		for (const model of group.models) {
			const score = matchScore(typed, model.text);
			if (score !== undefined) found.push({ model, score });
		}
	}
	return found.sort((a, b) => a.score - b.score).map((each) => each.model);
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
