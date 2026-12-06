// What the shared stand-in (`stand-in.ts`) takes in place of `@earendil-works/p4/v1`, so that its script holds the
// page's bridge and the schema checks, not p4's whole API (`build.ts` aliases the module to this file): Chord's schema
// helpers as they are, the page's own `checkValue` (its validator compiled once per schema, as on the page), `plugin`
// with only its `id` (the bridge's names; the real one brings the things layer's definers), and failures on the
// console.

export { arr, int, lit, nul, num, obj, opt, type Schema, type Static, str, union } from "@earendil-works/chord";
// The base's module itself, browser-safe and without the rest of `/v1`: the stand-in checks as the page does.
export { checkValue } from "../../../../src/api/v1/check-value.ts";

/** A context for `reportError`, which the stand-in ignores. */
export const BACKGROUND_CONTEXT = undefined;

/** Reports a failure nobody awaits on the console, where a host's test reads the page's log. */
export function reportError(what: string, error: unknown, _context: unknown): void {
	console.error(`${what}: ${typeof error === "string" ? error : String(error)}`);
}

/** The part of `plugin(name)` the bridge uses: `<package>.<short>`, as the real one makes it. */
export function plugin<const P extends string>(name: P): { id<const S extends string>(short: S): `${P}.${S}` } {
	return { id: (short) => `${name}.${short}` };
}
