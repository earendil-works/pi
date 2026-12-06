// An id or a name inside a text that holds no `/` (target §2, "Names"): an address's path segment, a Durable signal's
// name. `pathName` writes the id's `/` as `:`, which no npm package name, Chord name or id holds; `idOfPath` reads it
// back, checked against the brand's schema (an address is a trust boundary). Browser-safe, on every host (`/v1`).

import type { Schema, Static } from "@earendil-works/chord";
import { checkValue } from "./check-value.ts";

/** `id` (a name or an id of Chord's name characters) for a text that holds no `/`: its `/` written `:`. */
export function pathName(id: string): string {
	return id.replaceAll("/", ":");
}

/**
 * The id `pathName` wrote into `segment`, checked against its brand's schema (`idOfPath(segment, ViewId)`), or
 * `undefined` when the text isn't one.
 */
export function idOfPath<S extends Schema<string>>(segment: string, schema: S): Static<S> | undefined {
	const id = segment.replaceAll(":", "/");
	// The ids read back from such a text are made here, each checked against its brand's schema.
	return checkValue(schema, id) === undefined ? (id as Static<S>) : undefined;
}
