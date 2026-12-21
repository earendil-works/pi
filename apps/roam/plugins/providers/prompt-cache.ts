// A model provider's prompt cache settings changed on the server (`ModelProviderV4`'s `setPromptCache`), for the
// built-in kinds' store and for a kind that keeps them as a thing value.

import type { Ctx, PiRoamPrincipal, ThingValueAt } from "@earendil-works/pi-roam/v1";
import type { PromptCache, PromptCacheChange } from "./contract.ts";

/** `current` with `change`'s fields given, the others kept. */
export function changedPromptCache(current: PromptCache, change: PromptCacheChange): PromptCache {
	return { retention: change.retention ?? current.retention, warm: change.warm ?? current.warm };
}

/** Applies `change` to the settings in thing value `value`; answers them as committed. */
export async function setPromptCache(
	value: ThingValueAt<PromptCache>,
	change: PromptCacheChange,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<PromptCache> {
	let committed: PromptCache | undefined;
	await value.update((current) => {
		committed = changedPromptCache(current, change);
		return committed;
	}, ctx);
	// `update` resolves once its function ran and the change committed.
	return committed!;
}
