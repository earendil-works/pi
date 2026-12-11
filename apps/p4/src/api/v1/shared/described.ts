// `described`: a schema with a description, on every host (`/v1`). Chord's schema helpers take no annotations, but a
// tool's parameters and answer are read by a model: code mode renders a property's description as a comment beside
// it in the declaration `api()` shows, so each field says what it means where the model reads its type. A description is
// a JSON Schema annotation: it never changes what the schema accepts, and Chord's fingerprint leaves it out.

import type { Schema } from "@earendil-works/chord";

/** `schema` with `text` as its description: what a model reads beside the field in a tool's declaration. */
export function described<S extends Schema>(schema: S, text: string): S {
	return { ...schema, description: text };
}
