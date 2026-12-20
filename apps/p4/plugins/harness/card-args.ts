// What the things tools' cards read of a call's arguments (target §18, "Tool cards"): the whole arguments a model gave
// (a trust boundary: any JSON), none of a settled script's cut text. Browser-safe.

import type { CardCall } from "@earendil-works/p4/v1/web/transcript";

/** Argument `name` of a call's whole arguments; a cut text gives none. */
export function argument(call: CardCall, name: string): unknown {
	return call.args.kind === "cut" ? undefined : call.args.value[name];
}

/** A label's `object`: a text argument as it is (a plugin role's name), else none. */
export function withObject(value: unknown): { readonly object?: string } {
	return typeof value === "string" ? { object: value } : {};
}

/** A label's `object`: a name given in quotes (“Family”), else none. */
export function quotedObject(value: unknown): { readonly object?: string } {
	return typeof value === "string" ? { object: `“${value}”` } : {};
}
