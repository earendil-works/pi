// `described`: a schema with a description, on every host (`/v1`).
// Chord's schema helpers take no annotations, but a model reads a tool's parameters and answer: code mode shows a
// property's description as a comment beside it in `api()`'s declaration. A description never changes what the schema
// accepts, and Chord's fingerprint leaves it out.

import type { Schema } from "@earendil-works/chord";

/** `schema` with `text` as its description: what a model reads beside the field in a tool's declaration. */
export function described<S extends Schema>(schema: S, text: string): S {
	return { ...schema, description: text };
}
