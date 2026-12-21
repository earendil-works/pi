// What the things tools' cards read of a call's arguments (target §18, "Tool cards"): the whole arguments a model gave
// (a trust boundary: any JSON), none of a settled script's cut text. Browser-safe.

import type { CardCall } from "@earendil-works/pi-roam/v1/web/transcript";

/** Argument `name` of a call's whole arguments; a cut text gives none. */
export function argument(call: CardCall, name: string): unknown {
	return call.args.kind === "cut" ? undefined : call.args.value[name];
}

/** Argument `name` when it is a text (a name, a plugin role), as a card's object; none otherwise. */
export function textArgument(call: CardCall, name: string): string | undefined {
	const value = argument(call, name);
	return typeof value === "string" ? value : undefined;
}
