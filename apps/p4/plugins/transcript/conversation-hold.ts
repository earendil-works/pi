// A conversation's feed held by a part that shows it (the transcript, the steps view, the composer: each holds the same
// page reference through `useHeld`), answered in the hold's four states with the page's model of the feed once the
// reader may read it: one switch at each part, so loading, a refusal and a failure each say their own words.

import type { SessionId } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { AgentConversation } from "@earendil-works/p4/v1/sessions";
import { type Held, useHeld } from "@earendil-works/p4/v1/web";
import type { ConversationModel, ConversationModels } from "./conversation-model.ts";

/**
 * A conversation's feed as a part has it: loading (also while the conversation isn't known yet), not available (the
 * hold's, or held without Read), failed with the hold's words, or ready with the feed and its model.
 */
export type ConversationHold =
	| { readonly kind: "loading" }
	| { readonly kind: "unavailable" }
	| { readonly kind: "failed"; readonly error: string }
	| {
			readonly kind: "ready";
			readonly conversation: ConversationKey;
			readonly feed: Held<typeof AgentConversation>;
			readonly model: ConversationModel;
	  };

/** A hold reading no member: the model follows the feed's view itself. */
const NO_READ = [] as const;

/** `session`'s `conversation`'s feed and its model among `models` (see the file's head). */
export function useConversationHold(
	models: ConversationModels,
	session: SessionId,
	conversation: ConversationKey | undefined,
): ConversationHold {
	const hold = useHeld(AgentConversation, conversation === undefined ? undefined : { session, conversation }, NO_READ);
	if (conversation === undefined) return LOADING;
	switch (hold.kind) {
		case "loading":
			return LOADING;
		case "unavailable":
			return UNAVAILABLE;
		case "failed":
			return hold;
		case "ready": {
			const reader = hold.held.can.read;
			return reader === undefined
				? UNAVAILABLE
				: { kind: "ready", conversation, feed: hold.held, model: models.of(reader) };
		}
	}
}

const LOADING: ConversationHold = { kind: "loading" };
const UNAVAILABLE: ConversationHold = { kind: "unavailable" };
