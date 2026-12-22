// How a location's look stands, as the prompt plugin's location lists give it: one value with what was found in it, so
// no holder ever sees a look that found something without its contents.

import { lit, obj, type Schema, union } from "@earendil-works/pi-roam/v1";

/** A look's outcome: before the first look, the machine can't be reached now, or what it found (`F`). */
export type Looked<F extends { readonly kind: "found" }> =
	| { readonly kind: "reading" }
	| { readonly kind: "failed" }
	| F;

/** The schema of a look whose find is `found` (an object of kind `found`, its arrays in the order found): see `Looked`. */
export function lookedOf<S extends Schema>(found: S) {
	return union([obj({ kind: lit("reading") }), obj({ kind: lit("failed") }), found]);
}
