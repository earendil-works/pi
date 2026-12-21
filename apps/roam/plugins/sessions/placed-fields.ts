// Fields that may name a location, with that location placed: a location given is placed, an absent or cleared one
// kept; a location choice's folder placed the same way, a scratch choice kept (its folder is made at each make). Shared
// by the server and the worker.

import type { Location, LocationInput } from "@earendil-works/pi-roam/v1/harness";
import type { LocationChoiceInputOrNull, LocationChoiceOrNull } from "./contract.ts";

/** `fields` with their location placed by `place`; one left out or cleared (`null`) as it is. */
export async function withPlacedLocation<F extends { readonly location?: LocationInput | null }>(
	fields: F,
	place: (location: LocationInput) => Promise<Location>,
): Promise<Omit<F, "location"> & { readonly location?: Location | null }> {
	const { location, ...rest } = fields;
	if (location === undefined) return rest;
	return { ...rest, location: location === null ? null : await place(location) };
}

/** `fields` with their location choice's folder placed by `place`; a scratch choice, or one left out or `null`, kept. */
export async function withPlacedChoice<F extends { readonly location?: LocationChoiceInputOrNull }>(
	fields: F,
	place: (location: LocationInput) => Promise<Location>,
): Promise<Omit<F, "location"> & { readonly location?: LocationChoiceOrNull }> {
	const { location, ...rest } = fields;
	if (location === undefined) return rest;
	if (location === null || location.kind === "scratch") return { ...rest, location };
	return { ...rest, location: { kind: "folder", location: await place(location.location) } };
}
