// The model picker's list (`model-picker.tsx`; Ramiz's model list in p3's max-roam): before anything is typed, the
// models grouped by model provider, the one in use first, then those whose model was chosen last on this device, then
// the rest nearest first; the models in a group by name. A group is headed by its provider's own name (its row's
// `name`: "Personal Radius" and "Radius models" apart, though both are Radius); its words search by both names. While searching, one list ranked by how well each model
// matches, among equal matches in the groups' order. The words and the match are `search.ts`'s, the server's
// `SessionModels.list` rule, folded once per change of the rows. Plain TypeScript, so tests import it.

import type { ModelInfo, ProviderId, ProviderRows } from "./contract.ts";
import { providersPlugin } from "./plugin.ts";
import { matches, providerWords, searchWords, startsOne } from "./search.ts";

/**
 * A model the picker lists: its model provider (the thing), the provider's name as people know it (`providerLabel`, its
 * row's `name`), the model, its name's and id's words as `searchWords` folds them, and `key`, the provider and the
 * model's id (its React key: two providers may offer one model id). One object for as long as the model and its
 * provider's name stay (`listedProviders`' `before`), so a memoized row renders only for its own change.
 */
export type ListedModel = {
	readonly key: string;
	readonly provider: ProviderId;
	readonly providerLabel: string;
	readonly info: ModelInfo;
	readonly nameWords: readonly string[];
	readonly idWords: readonly string[];
};

/**
 * One model provider's models as the picker lists them, by name, headed by its name as people know it
 * (`providerLabel`), with its names' folded words (its own and its pi-ai provider's).
 */
export type ModelGroup = {
	readonly provider: ProviderId;
	readonly providerLabel: string;
	readonly providerWords: readonly string[];
	readonly models: readonly ListedModel[];
};

/**
 * The providers of `rows` (nearest last, as the hooks answer them) as the picker lists them, in the rows' order: each
 * model's and provider's words folded once per change of the rows, never per keystroke; a provider offering no model
 * left out. A model listed in `before` (the listing of the rows before) with the same provider name and the same
 * fields keeps its object there: the rows arrive as new objects with every change, so they are compared field by
 * field.
 */
export function listedProviders(
	rows: readonly ProviderRows[],
	before: readonly ModelGroup[] = NO_GROUPS,
): readonly ModelGroup[] {
	const kept = new Map<string, ListedModel>();
	for (const group of before) for (const listed of group.models) kept.set(listed.key, listed);
	const groups: ModelGroup[] = [];
	for (const row of rows) {
		if (row.models.length === 0) continue;
		const { provider, name: providerLabel } = row;
		const models = row.models
			.slice()
			.sort(byName)
			.map((info): ListedModel => {
				// A provider id holds no line break: the key names one provider's one model.
				const key = `${provider}\n${info.model}`;
				const last = kept.get(key);
				if (last !== undefined && last.providerLabel === providerLabel && sameInfo(last.info, info)) return last;
				return {
					key,
					provider,
					providerLabel,
					info,
					nameWords: searchWords(info.name),
					idWords: searchWords(info.model),
				};
			});
		groups.push({ provider, providerLabel, providerWords: providerWords(row), models });
	}
	return groups;
}

/** No listing before: every model listed anew. */
const NO_GROUPS: readonly ModelGroup[] = [];

/** Whether two models' summaries say the same, field by field. */
function sameInfo(a: ModelInfo, b: ModelInfo): boolean {
	return (
		a.model === b.model &&
		a.name === b.name &&
		a.reasoning === b.reasoning &&
		a.contextWindow === b.contextWindow &&
		a.cost.input === b.cost.input &&
		a.cost.output === b.cost.output &&
		a.cost.cacheRead === b.cost.cacheRead &&
		a.cost.cacheWrite === b.cost.cacheWrite
	);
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
 * The models of `groups` that match the words `typed` (folded by `searchWords`), best first: every word typed starts a
 * word of the model's name, id or provider (`search.ts`'s `matches`: "opus 4" finds "Claude Opus 4.1"; letters are not
 * matched apart from their words). Best: the name starting with what is typed, word by word; then every word typed
 * starting a word of the name; then one starting the provider's name; then the rest (by the id). Among equal matches,
 * the groups' order, then the name: the order the groups are walked in, so each rank is a list kept in that order.
 */
export function rankedModels(groups: readonly ModelGroup[], typed: readonly string[]): readonly ListedModel[] {
	const lastTyped = typed.length - 1;
	// Word by word, the last typed word a prefix: "claude-opus" and "opus  4" rank as "claude opus" and "opus 4" do.
	const nameStarts = (name: readonly string[]): boolean =>
		typed.every((word, at) => (at === lastTyped ? name[at]?.startsWith(word) : name[at] === word));
	const ranks: [ListedModel[], ListedModel[], ListedModel[], ListedModel[]] = [[], [], [], []];
	for (const group of groups) {
		for (const model of group.models) {
			if (!matches(typed, group.providerWords, model.nameWords, model.idWords)) continue;
			const rank = nameStarts(model.nameWords)
				? 0
				: typed.every((word) => startsOne(word, model.nameWords))
					? 1
					: typed.some((word) => startsOne(word, group.providerWords))
						? 2
						: 3;
			ranks[rank].push(model);
		}
	}
	return ranks.flat();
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
