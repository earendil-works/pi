// The ingestion contract shared by search's two facets. A worker can report only its own session.

import {
	arr,
	EpochMs,
	int,
	method,
	nul,
	obj,
	oneOf,
	Server,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/p4/v1";
import { ConversationKey } from "@earendil-works/p4/v1/harness";
import type { EntryId } from "@earendil-works/pi-durable";
import { searchPlugin } from "./plugin.ts";

const Through = int<EntryId | 0>({ min: 0 });
const Generation = str({ min: 36, max: 36 });

const Bookmark = obj({ generation: Generation, through: Through });

/** A saved bookmark, or null when the index cannot accept the range. */
export const AvailableBookmark = union([Bookmark, nul()]);

/** Where to resume scanning and which index generation can accept the scan. */
export type Bookmark = Static<typeof Bookmark>;

const Message = obj({
	entry: int<EntryId>({ min: 1 }),
	role: oneOf("user", "assistant"),
	messageAt: EpochMs,
	text: str(),
});

/** The most messages one feed batch can report. */
export const BATCH_SIZE = 200;

/** The scanned range and its searchable messages, shared with the server-local index. */
export const BatchFields = {
	conversation: ConversationKey,
	generation: Generation,
	after: Through,
	through: Through,
	messages: arr(Message, { max: BATCH_SIZE }),
};

const FeedBatch = obj(BatchFields);

/** A worker's report of one scanned range. The session comes from its identity, not from the report. */
export type FeedBatch = Static<typeof FeedBatch>;

export const TrimFields = { conversation: ConversationKey, bookmark: Bookmark, through: Through };
const FeedTrim = obj(TrimFields);

/** An index bookmark that is ahead of the conversation's recovered transcript. */
export type FeedTrim = Static<typeof FeedTrim>;

/** A session worker's write-only access to the index. */
export const SearchFeed = searchPlugin.remote("feed", {
	// 2: repair a conversation whose bookmark outlived its transcript tail.
	version: 2,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ session: SessionId }),
	methods: {
		bookmark: method(obj({ conversation: ConversationKey }), AvailableBookmark),
		index: method(FeedBatch, AvailableBookmark),
		trim: method(FeedTrim, AvailableBookmark),
	},
});
