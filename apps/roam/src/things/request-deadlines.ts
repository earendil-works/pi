// The request store's deadline (`deadlines.ts` runs it): an open request's expiry. A closed request stays until its
// workspace or asking session is removed, so its cards and Inbox history keep reading it.

import type { EpochMs } from "@earendil-works/pi-roam/v1";
import type { RequestId } from "./request-contract.ts";

/** The earliest open request's expiry, supplied by the store's indexed head. */
export type RequestDeadline = {
	readonly request: RequestId;
	readonly at: EpochMs;
};
