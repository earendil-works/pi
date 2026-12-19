// A conversation's feed held by a part that shows it, answered in the hold's four states with the page's model of it.
// Each part holds the same page reference through `useHeld`. One answer per change of the hold (a memo or a `memo`
// child may take it). While a part holds the feed ready, the model follows its view through the part's `useAction`
// of the feed (its `overlap` of the language when it began: a language change follows nothing again).

import type { SessionId } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { AgentConversation } from "@earendil-works/p4/v1/sessions";
import { type Held, useAction, useHeld } from "@earendil-works/p4/v1/web";
import { useContext, useEffectEvent, useLayoutEffect, useMemo } from "react";
import { ConversationContract } from "./contract.web.ts";
import type { ConversationModel, ConversationModels } from "./conversation-model.ts";

/**
 * A conversation's feed as a part has it: loading (also while the conversation isn't known yet), not available (the
 * hold's, with the host's words where it gave some, or held without Read), failed with the hold's words, or ready with
 * the feed and its model.
 */
export type ConversationHold =
	| { readonly kind: "loading" }
	| { readonly kind: "unavailable"; readonly why: string | undefined }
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
	const contract = useContext(ConversationContract) ?? AgentConversation;
	const hold = useHeld(contract, conversation === undefined ? undefined : { session, conversation }, NO_READ);
	const reader = hold.kind === "ready" ? hold.held.can.read : undefined;
	const model = reader === undefined ? undefined : models.of(reader);
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);
	const run = useEffectEvent(action.overlap);
	// The first follower takes an already admitted view before paint, never during a render React might abandon.
	useLayoutEffect(() => model?.follow(run), [model]);
	return useMemo((): ConversationHold => {
		if (conversation === undefined) return LOADING;
		switch (hold.kind) {
			case "loading":
				return LOADING;
			case "unavailable":
			case "failed":
				return hold;
			case "ready":
				return model === undefined ? NO_READ_HELD : { kind: "ready", conversation, feed: hold.held, model };
		}
	}, [hold, conversation, model]);
}

const LOADING: ConversationHold = { kind: "loading" };
/** Held without Read: the one refusal with no words of the host's. */
const NO_READ_HELD: ConversationHold = { kind: "unavailable", why: undefined };
