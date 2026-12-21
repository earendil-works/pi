// The read-only tabs opened from committed context markers. Only their entry addresses go into the session area.

import type { EntryId } from "@earendil-works/pi-durable";
import { checkValue } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { RouteShape } from "@earendil-works/pi-roam/v1/web";
import { transcriptWeb } from "./web-plugin.ts";

/** A committed entry in the conversation that wrote it. */
export type ContextSpot = { readonly conversation: ConversationKey; readonly entry: EntryId };

export const SummaryPane = transcriptWeb.sidePart<ContextSpot | undefined>("summary");
export const NotePane = transcriptWeb.sidePart<ContextSpot | undefined>("note");

/** Both tabs take a conversation and entry in canonical decimal form. The empty start names no entry. */
export const contextRoute: RouteShape<ContextSpot | undefined> = {
	parse: (segments) => {
		const [conversation, id] = segments;
		if (conversation === undefined) return { value: undefined, inner: [] };
		if (segments.length !== 2 || checkValue(ConversationKey, conversation) !== undefined) return undefined;
		const entry = Number(id);
		if (!Number.isSafeInteger(entry) || entry < 1 || String(entry) !== id) return undefined;
		// SAFETY: the conversation passed its brand's schema; the entry is a canonical, positive safe integer.
		return { value: { conversation: conversation as ConversationKey, entry: entry as EntryId }, inner: [] };
	},
	format: (spot) => (spot === undefined ? [] : [spot.conversation, String(spot.entry)]),
};
