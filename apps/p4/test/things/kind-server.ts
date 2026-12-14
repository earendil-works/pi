// A kind's tests' helpers only built-ins use, beside `/v1/testing`'s `kindServer`: the kind server's maker (`BY`) and a
// person it makes an Editor (`editorIn`), its variant with the whole test host and a choice of telemetry
// (`kindServerOn`), a person's principal, a refusal's message key, and the session's objects a shaping part gets on
// this tier.

import { isChordError } from "@earendil-works/p4/v1";
import { messageKey } from "../../src/api/v1/testing/kind-server.ts";

/** A person's principal. */
export type { PagePerson as Person } from "@earendil-works/p4/v1/testing";
export { BY, editorIn, kindServerOn, workerObjects } from "../../src/api/v1/testing/kind-server.ts";

/** A refusal's message key (`forbidden` only), else what failed: for a case naming its rule's assertion. */
export function refusalKey(error: unknown): string {
	if (!isChordError(error) || error.code !== "forbidden") return String(error);
	return String(messageKey(error));
}
