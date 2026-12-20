// The request store's deadlines (`deadlines.ts` runs them): an open request's expiry and a closed one's purge.

import type { EpochMs } from "@earendil-works/p4/v1";
import type { RequestId } from "./request-contract.ts";

/** The earliest pending expiry or purge, supplied by the store's indexed heads. */
export type RequestDeadline = {
	readonly request: RequestId;
	readonly kind: "expire" | "purge";
	readonly at: EpochMs;
};

/** How long a closed request is kept. */
export const REQUEST_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
