// Fields that may name a location (a subagent's first choices, session defaults' fields) with that location placed:
// the server's writers and the agents' Defaults make place a location given and keep an absent or cleared one. Shared:
// the server and the worker import it.

import type { Location, LocationInput } from "@earendil-works/p4/v1/harness";

/** `fields` with their location placed by `place`; one left out or cleared (`null`) as it is. */
export async function withPlacedLocation<F extends { readonly location?: LocationInput | null }>(
	fields: F,
	place: (location: LocationInput) => Promise<Location>,
): Promise<Omit<F, "location"> & { readonly location?: Location | null }> {
	const { location, ...rest } = fields;
	if (location === undefined) return rest;
	return { ...rest, location: location === null ? null : await place(location) };
}
