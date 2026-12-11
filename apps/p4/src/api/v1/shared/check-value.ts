// `checkValue`: a value from outside checked against a schema at a plugin's own trust boundary, on every host (`/v1`):
// a make's input on the server, a message the native app sends the page, stored data a page reads. Browser-safe: the
// validator compiles without `eval` and imports no Node module.

import type { Schema } from "@earendil-works/chord";
import { compile, type JsonSchema, type Validator } from "@earendil-works/pi-schema";

/**
 * Why `value` does not have `schema`'s shape (its first error, with the JSON Pointer path), or `undefined` when it
 * does: for a trust boundary of a plugin's own (a make's input checked against a kind's schema, a message from outside
 * the page). The schema's validator is compiled at its first check and kept while the schema lives.
 */
export function checkValue(schema: Schema, value: unknown): string | undefined {
	let validator = validators.get(schema);
	if (validator === undefined) {
		// A Chord schema is a JSON Schema.
		validator = compile(schema as JsonSchema);
		validators.set(schema, validator);
	}
	if (validator.check(value)) return undefined;
	// A value that failed the check has at least one error.
	const error = validator.errors(value)[0]!;
	return `${error.path || "/"}: ${error.message}`;
}

/** The compiled validators of the schemas checked so far, by schema. */
const validators = new WeakMap<Schema, Validator>();
