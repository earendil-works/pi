// The model a new session uses while Session defaults name none (`firstOffered`, in the providers' page contract):
// the coding app's start composer, Home's Session defaults and the onboarding tour show it.

import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { ProviderRows } from "./contract.ts";

/**
 * The first model the nearest provider with models offers (rows come nearest last), at the medium level; `null` with
 * none, or while the rows load.
 */
export function firstOffered(rows: readonly ProviderRows[] | undefined): ModelChoice | null {
	const row = rows?.findLast((each) => each.models.length > 0);
	const info = row?.models[0];
	return row === undefined || info === undefined
		? null
		: { provider: row.provider, model: info.model, thinking: "medium" };
}
