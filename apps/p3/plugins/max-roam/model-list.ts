// The model picker's list (composer.tsx, `ModelPickers`): before anything is typed, the models grouped by provider,
// the groups by when their provider was last used, the models in a group by name; while searching, one list, by how
// well each model matches, and among equal matches in the groups' order. Plain TypeScript, so tests import it.

export type ListedModel = { readonly id: string; readonly provider: string; readonly name: string };

/** Providers kept at the top of the list, in this order, above the most recently used ones. */
export const PINNED_PROVIDERS: readonly string[] = [];

/** Where the device keeps when each provider's model was last chosen: provider → time (ms). */
const RECENT = "max-roam.model-providers";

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

/** Notes that a model of `provider` was chosen now. */
export function usedProvider(provider: string): void {
	const recent = new Map(recentProviders());
	recent.set(provider, Date.now());
	storage()?.setItem(RECENT, JSON.stringify(Object.fromEntries(recent)));
}

/**
 * The providers in the list's order: the pinned ones first, then the one in use, then by when they were last chosen
 * (the most recent first), then by name.
 */
export function providerOrder(
	providers: Iterable<string>,
	recent: ReadonlyMap<string, number>,
	current: string | undefined,
): readonly string[] {
	const pinned = (provider: string): number => {
		const at = PINNED_PROVIDERS.indexOf(provider);
		return at === -1 ? Number.POSITIVE_INFINITY : at;
	};
	const used = (provider: string): number =>
		provider === current ? Number.POSITIVE_INFINITY : (recent.get(provider) ?? Number.NEGATIVE_INFINITY);
	return [...new Set(providers)].sort((a, b) => pinned(a) - pinned(b) || used(b) - used(a) || a.localeCompare(b) || 0);
}

const byName = (a: ListedModel, b: ListedModel): number => a.name.localeCompare(b.name) || a.id.localeCompare(b.id);

/** The groups before anything is typed: each provider's models by name, the providers in `order`. */
export function groupedModels(
	models: readonly ListedModel[],
	order: readonly string[],
): readonly { readonly provider: string; readonly models: readonly ListedModel[] }[] {
	return order
		.map((provider) => ({ provider, models: models.filter((model) => model.provider === provider).sort(byName) }))
		.filter((group) => group.models.length > 0);
}

/** Text as it is compared: lower case, without accents. */
const plain = (text: string): string =>
	text
		.normalize("NFD")
		.replace(/\p{Diacritic}/gu, "")
		.toLowerCase();

/** The words of a name, an ID or a provider: split at spaces and at the marks between an ID's parts. */
const words = (text: string): readonly string[] =>
	plain(text)
		.split(/[\s/:_-]+/)
		.filter(Boolean);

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
	const whole = plain(query.trim());
	const rank = (model: ListedModel): number | undefined => {
		const name = words(model.name);
		const all = [...name, ...words(model.id), ...words(model.provider)];
		if (!typed.every((word) => all.some((each) => each.startsWith(word)))) return undefined;
		if (plain(model.name).startsWith(whole)) return 0;
		if (typed.every((word) => name.some((each) => each.startsWith(word)))) return 1;
		if (typed.some((word) => words(model.provider).some((each) => each.startsWith(word)))) return 2;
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
