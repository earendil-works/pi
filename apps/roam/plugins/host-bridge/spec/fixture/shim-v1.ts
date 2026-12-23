// What the stand-in takes in place of `@earendil-works/pi-roam/v1` (`build.ts`): the schema builders, the page's own
// `checkValue` (its validator compiled once per schema, as on the page), and failures on the console.

export { arr, bool, int, lit, nul, num, obj, opt, type Schema, type Static, str, union } from "@earendil-works/chord";
// The base's module itself, browser-safe and without the rest of `/v1`: the stand-in checks as the page does.
export { checkValue } from "../../../../test/check-value.ts";

/** Reports a failure nobody awaits on the console, where a host's test reads the page's log. */
export function reportError(what: string, error: unknown): void {
	console.error(`${what}: ${typeof error === "string" ? error : String(error)}`);
}
