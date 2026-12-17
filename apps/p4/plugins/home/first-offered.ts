// The model a new session uses while Session defaults name none (`firstOffered`): Home's Session defaults act shows it,
// and other plugins' pages (the onboarding) take it from Home's page contract. A file of its own so the contract's copy
// in an importer brings this rule alone, not the act's components and styles.

import type { ModelChoice } from "@earendil-works/p4/v1/harness";
import type { ProviderRows } from "@earendil-works/p4/v1/providers";

/** The model a new session uses while none is chosen: the first one offered, at the medium level. */
export function firstOffered(rows: readonly ProviderRows[] | undefined): ModelChoice | null {
	const row = rows?.findLast((each) => each.models.length > 0);
	const info = row?.models[0];
	return row === undefined || info === undefined
		? null
		: { provider: row.provider, model: info.model, thinking: "medium" };
}
