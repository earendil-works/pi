// What a transcript's rows share, given once per transcript (a stable value, so no row re-renders when the transcript
// does). A row reads one live slice, or one part of one, and re-renders only when that changes; a settled call's status
// is its result's, following nothing live.

import type { ImageViewerHandle } from "@earendil-works/elanor-react";
import type { Context, SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import type { Held } from "@earendil-works/pi-roam/v1/web";
import { createContext, useCallback, useContext, useMemo, useSyncExternalStore } from "react";
import { callStatus } from "./cards.ts";
import type { CallStatus, Quote } from "./contract.web.ts";
import type { ConversationModel } from "./conversation-model.ts";
import type { WaitingLines } from "./in-place.ts";
import type { LiveNestedSlot, LiveSlot, LiveStore, SliceKey, SliceOf } from "./live-store.ts";
import type { PictureUrls } from "./picture-urls.ts";
import type { PictureItem } from "./picture-viewer.tsx";
import type { Reveals } from "./reveals.ts";
import type { AnswerRowOf, CallRef } from "./rows.ts";
import type { ShownTracker } from "./shown.ts";

/** A transcript's shared parts (see the file's head). */
export type TranscriptShared = {
	readonly model: ConversationModel;
	/** Fetch earlier pages and gaps only when the reader presses their controls. */
	readonly deferEarlier: boolean;
	readonly loadGapsManually: boolean;
	/** The conversation's feed as held: what the rows' calls (earlier pages, gaps, pictures) name (`useAction(feed)`). */
	readonly feed: Held<typeof AgentConversation>;
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly shown: ShownTracker;
	/** The reveals of the texts written while the transcript shows. */
	readonly reveals: Reveals;
	/** The run's lines on screen that wait for a first step, which an answer may take the place of. */
	readonly waiting: WaitingLines;
	/** Quotes into the host's composer (`TranscriptProps.onQuote`); none when the host gave none. */
	readonly quote: ((quote: Quote) => void) | undefined;
	/** Opens the host's model picker (`TranscriptProps.onPickModel`); none when the host gave none. */
	readonly pickModel: (() => void) | undefined;
	/** Takes back the reader's own queued message `item` (the feed's `withdraw`); none without Send. */
	readonly withdraw: ((item: number, context: Context) => Promise<"withdrawn" | "gone">) | undefined;
	/** Sends the reader's own queued steer `item` now (the feed's `sendNow`); none without Send. */
	readonly sendNow: ((item: number, context: Context) => Promise<null>) | undefined;
	/** Opens the transcript's picture viewer: a press on a picture of its rows. */
	readonly pictures: ImageViewerHandle<PictureItem>;
	/** The transcript's pictures' bytes, held by its grids and its viewer. */
	readonly pictureUrls: PictureUrls;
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
	return useSyncExternalStore(useSliceSubscribe(live, key), () => live.get(key));
}

/**
 * What `select` picks of live slice `key` (one call's nested slot, one part of the streaming answer), re-rendering only
 * when that changes: `select` answers a part the store keeps while unchanged (an object of the replica, a scalar), so a
 * frame that changes a sibling renders nothing here.
 */
export function useLiveSelection<K extends SliceKey, T>(key: K, select: (slice: SliceOf<K>) => T): T {
	const { live } = useTranscript().model;
	return useSyncExternalStore(useSliceSubscribe(live, key), () => select(live.get(key)));
}

/**
 * The `subscribe` of slice `key` for `useSyncExternalStore`: one function while the store and the key stay (a new one
 * each render would make React unsubscribe and subscribe again at every render).
 */
export function useSliceSubscribe(live: LiveStore, key: SliceKey): (listener: () => void) => () => void {
	return useCallback((listener: () => void) => live.subscribe(key, listener), [live, key]);
}

/**
 * `call`'s status (`callStatus`): a settled call's from its result, following nothing (a later run's start or end
 * renders it not); a running one's from its own slot and whether a run goes on.
 */
export function useCallStatus(call: CallRef): CallStatus {
	const { live } = useTranscript().model;
	const settled = call.result !== undefined;
	const slot = `slot:${call.toolCall}` as const;
	const subscribe = useCallback(
		(listener: () => void) => {
			if (settled) return NOTHING_FOLLOWED;
			const stops = [live.subscribe(slot, listener), live.subscribe("busy", listener)];
			return () => {
				for (const stop of stops) stop();
			};
		},
		[live, slot, settled],
	);
	return useSyncExternalStore(subscribe, () => callStatus(call, live.get(slot), live.get("busy")));
}

/** What a settled call's status follows: nothing. */
const NOTHING_FOLLOWED = (): void => {};

/**
 * The answer being written while `row` is its streaming row, re-rendering at the frames that change it; a committed
 * answer's row follows nothing (it reads its entry) and gets `undefined`.
 */
export function useStreamingAnswer(row: AnswerRowOf): SliceOf<"answer"> {
	const { live } = useTranscript().model;
	const streaming = row.kind === "streaming";
	const follow = useCallback(
		(listener: () => void) => (streaming ? live.subscribe("answer", listener) : NOTHING_FOLLOWED),
		[live, streaming],
	);
	return useSyncExternalStore(follow, () => (streaming ? live.get("answer") : undefined));
}

/**
 * `call`'s live slot and its nested slots (a script's calls) while it runs, re-rendering at the frames that change
 * them; a settled call follows neither (its card reads its result: `toolCallOf`). One pair while both stay.
 */
export function useCallSlots(call: CallRef): readonly [LiveSlot | undefined, readonly LiveNestedSlot[] | undefined] {
	const { live } = useTranscript().model;
	const settled = call.result !== undefined;
	const slotKey = `slot:${call.toolCall}` as const;
	const nestedKey = `nested:${call.toolCall}` as const;
	const followSlot = useCallback(
		(listener: () => void) => (settled ? NOTHING_FOLLOWED : live.subscribe(slotKey, listener)),
		[live, slotKey, settled],
	);
	const followNested = useCallback(
		(listener: () => void) => (settled ? NOTHING_FOLLOWED : live.subscribe(nestedKey, listener)),
		[live, nestedKey, settled],
	);
	const slot = useSyncExternalStore(followSlot, () => (settled ? undefined : live.get(slotKey)));
	const nested = useSyncExternalStore(followNested, () => (settled ? undefined : live.get(nestedKey)));
	return useMemo(() => [slot, nested] as const, [slot, nested]);
}
