// Display order for provider lists, independent of provider factories and model catalogs.

/** Ids of the preferred partner providers, most preferred first. */
export const PREFERRED_PROVIDER_IDS: readonly string[] = ["radius", "openrouter"];

/** Whether the provider is a preferred partner. */
export function isPreferredProvider(providerId: string): boolean {
	return PREFERRED_PROVIDER_IDS.includes(providerId);
}

/** Orders providers: preferred partners first, in their order, then all others alphabetically by name. */
export function compareProviders(a: { id: string; name: string }, b: { id: string; name: string }): number {
	const rankA = preferredRank(a.id);
	const rankB = preferredRank(b.id);
	if (rankA !== rankB) return rankA - rankB;
	return a.name.localeCompare(b.name);
}

function preferredRank(providerId: string): number {
	const index = PREFERRED_PROVIDER_IDS.indexOf(providerId);
	return index === -1 ? PREFERRED_PROVIDER_IDS.length : index;
}
