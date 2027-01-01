// The sessions plugin's contract for worker facets (`@earendil-works/pi-roam/v1/worker/sessions`).

import type { Context } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { sessionsPlugin } from "./plugin.ts";

export { PlaceInput, placeOf } from "./place.ts";
export { StopsDoc } from "./stop.ts";

/** One conversation of the session, in its open harness (`SessionHarness`'s value). */
export type ConversationAt = { readonly open: OpenHarness; readonly conversation: ConversationKey };

/** What a plugin does to a conversation of its session. These are the running plugin's functions, whatever plugin asks. */
export type Conversations = {
	/**
	 * Stops it as a person's Stop does: counted, whatever runs in it aborted, and the people's queued messages kept for
	 * their senders' composers. It waits for the harness's parts first (a cancellation then does nothing); from there it
	 * runs to its end also when `context` is cancelled, which bounds only the wait for it.
	 */
	stop(at: ConversationAt, context: Context): Promise<void>;
	/** Withdraws every input still queued in it: for a conversation put away, whose queue nobody will place. */
	emptyQueue(at: ConversationAt, context: Context): Promise<void>;
};

/**
 * What other plugins' worker code does to a conversation (see the type): `self.registry(Conversations)` in an object,
 * `ctx.registry(Conversations)` in a call. Read `.value` at each use: a function kept from it is the old one once this
 * plugin is updated.
 */
export const Conversations = sessionsPlugin.registry<never, Conversations>("conversations", { version: 1 });
