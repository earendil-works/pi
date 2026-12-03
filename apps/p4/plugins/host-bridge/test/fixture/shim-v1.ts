// What the shared stand-in (`stand-in.ts`) takes in place of `@earendil-works/p4/v1`, so that its script holds the
// page's bridge and the schema checks, not p4's whole API (`build.ts` aliases the module to this file): Chord's schema
// helpers as they are, `checkValue` over pi-schema's compiler (its answer worded as p4's), and failures on the
// console.

import { compile, type JsonSchema, type Schema } from "@earendil-works/pi-schema";

export { arr, int, lit, nul, num, obj, opt, type Schema, type Static, str, union } from "@earendil-works/chord";

/** A context for `reportError`, which the stand-in ignores. */
export const BACKGROUND_CONTEXT = undefined;

/** Why `value` does not have `schema`'s shape (its first error), or `undefined` when it does. */
export function checkValue(schema: Schema, value: unknown): string | undefined {
	// A Chord schema is a JSON Schema.
	const validator = compile(schema as JsonSchema);
	if (validator.check(value)) return undefined;
	// A value that failed the check has at least one error.
	const error = validator.errors(value)[0]!;
	return `${error.path || "/"}: ${error.message}`;
}

/** Reports a failure nobody awaits on the console, where a host's test reads the page's log. */
export function reportError(what: string, error: unknown, _context: unknown): void {
	console.error(`${what}: ${typeof error === "string" ? error : String(error)}`);
}
