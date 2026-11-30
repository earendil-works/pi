// The facet's setup-scoped collector (target §19, D46): Chord takes one contribution per registry and facet, and the
// things layer's helpers (`thingPage`, `thingHarness`, `familyMembers`) may be called several times in
// one setup, so each call adds its entries to the facet's one contribution, an array, made at the first call.

import type { FacetSelf, Registry } from "@earendil-works/p4/v1";

/** Each setup's arrays, by registry name: the one value it contributed to each. */
const collected = new WeakMap<FacetSelf, Map<string, unknown[]>>();

/**
 * Adds `entries` to the setup's contribution to `registry`, contributing it at the first call. Chord reads a setup's
 * contributions once the setup returned, so every call of the setup is in the array before it is read.
 */
export function collect<T>(self: FacetSelf, registry: Registry<readonly T[], unknown>, entries: readonly T[]): void {
	let byRegistry = collected.get(self);
	if (byRegistry === undefined) {
		byRegistry = new Map();
		collected.set(self, byRegistry);
	}
	const contributed = byRegistry.get(registry.name);
	if (contributed !== undefined) {
		contributed.push(...entries);
		return;
	}
	const value: T[] = [...entries];
	byRegistry.set(registry.name, value);
	self.contribute(registry, value);
}
