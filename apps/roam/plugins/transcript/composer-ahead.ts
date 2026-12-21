// What the session's composer holds first, held ahead (`preHoldSessionComposer`) by whatever knows the conversation
// before the composer mounts: a session's screen once it knows its main conversation (the composer mounts only once
// the feed's Send is known, a round trip later), a rail row's press. The conversation's choice and the models offered
// both live on the server: asking starts no worker (the field's `Mentions`, on the worker, waits for the feed).

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { ConversationChoice } from "@earendil-works/pi-roam/v1/sessions";
import type { PreHold } from "@earendil-works/pi-roam/v1/web";
import { preHoldSessionModels } from "@earendil-works/pi-roam/v1/web/providers";

/** Holds ahead what the composer of `session`'s `conversation` reads first: its choice, the models offered. */
export function preHoldSessionComposer(preHold: PreHold, session: SessionId, conversation: ConversationKey): void {
	// No member of the choice is a followed one: any read set takes the same hold.
	preHold(ConversationChoice, { session, conversation }, NO_READ);
	preHoldSessionModels(preHold, session, "own");
}

/** A hold reading no member. */
const NO_READ = [] as const;
