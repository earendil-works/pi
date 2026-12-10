// What a transcript's rows share, given once per transcript (a stable value, so no row re-renders when the transcript
// does): the conversation's model (its live slices and its feed), where it is, the open runs' and unfolded messages'
// toggle, the tracker of answers on screen, the host's quote (when it quotes into a composer), its model pick (when it
// opens its composer's model picker) and the feed's `withdraw` (with Send: the reader's own queued messages are taken
// back through it); and the hook a row reads one live slice with (it re-renders at the frames that change that slice
// alone).

import type { Context, ConversationKey, SessionId } from "@earendil-works/p4/v1";
import { createContext, useContext, useSyncExternalStore } from "react";
import type { Quote } from "./contract.web.ts";
import type { ConversationModel } from "./conversation-model.ts";
import type { SliceKey, SliceOf } from "./live-store.ts";
import type { ShownTracker } from "./shown.ts";

/** A transcript's shared parts (see the file's head). */
export type TranscriptShared = {
	readonly model: ConversationModel;
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	/** Opens or closes the run whose first step's id is `run` (`stepId`), or unfolds or folds the message of row key `run`. */
	readonly toggle: (key: string, open: boolean) => void;
	readonly shown: ShownTracker;
	/** Quotes into the host's composer (`TranscriptProps.onQuote`); none when the host gave none. */
	readonly quote: ((quote: Quote) => void) | undefined;
	/** Opens the host's model picker (`TranscriptProps.onPickModel`); none when the host gave none. */
	readonly pickModel: (() => void) | undefined;
	/** Takes back the reader's own queued message `item` (the feed's `withdraw`); none without Send. */
	readonly withdraw: ((item: number, context: Context) => Promise<"withdrawn" | "gone">) | undefined;
};

/** The transcript's shared parts, for its rows. */
export const TranscriptContext = createContext<TranscriptShared | undefined>(undefined);

/** The shared parts of the transcript a row is in. */
export function useTranscript(): TranscriptShared {
	const shared = useContext(TranscriptContext);
	// A row renders only inside its transcript: the context is there by construction.
	return shared!;
}

/** Live slice `key` of the transcript's conversation, re-rendering at the frames that change it. */
export function useLiveSlice<K extends SliceKey>(key: K): SliceOf<K> {
	const { live } = useTranscript().model;
	return useSyncExternalStore(
		(listener) => live.subscribe(key, listener),
		() => live.get(key),
	);
}
