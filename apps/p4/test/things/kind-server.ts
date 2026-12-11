// The built-in plugins' leftovers of a kind's tests beside `/v1/testing`'s `kindServer`: who sets their things up
// (`BY`, the kind server's own maker), a person's principal, a refusal's message key, and the session's objects a
// shaping part gets on this tier.

import { isChordError, type P4Principal } from "@earendil-works/p4/v1";

export { BY, workerObjects } from "../../src/api/v1/testing/kind-server.ts";

/** A person's principal. */
export type Person = Extract<P4Principal, { kind: "person" }>;

/** A refusal's message key (`forbidden` only), else what failed: for a case naming its rule's assertion. */
export function refusalKey(error: unknown): string {
	if (!isChordError(error) || error.code !== "forbidden") return String(error);
	// The details are the refusal's own: `{ message }` as the plugin built it (a message as data).
	return String((error.details as { readonly message?: { readonly key?: string } } | undefined)?.message?.key);
}
