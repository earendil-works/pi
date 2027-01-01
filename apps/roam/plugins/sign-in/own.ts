// What the sign-in plugin's facets share: not its public API (its contract files).

import type { SignInId } from "@earendil-works/pi-roam/v1";

/**
 * The id of the sign-in a token `<id>.<secret>` names (`SignIns.issue`), or `undefined` for a text that is no token.
 */
export function signInOf(token: string): SignInId | undefined {
	const dot = token.indexOf(".");
	// The parse of a token `issue` made: its id is the text before the dot.
	return dot > 0 ? (token.slice(0, dot) as SignInId) : undefined;
}
