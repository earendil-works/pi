// Fields that may name a location, with that location placed: a location given is placed, an absent or cleared one
// kept. Shared by the server and the worker.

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
