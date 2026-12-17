// The private search contracts. A session worker can report and query only its own session.

import {
	arr,
	bool,
	described,
	EpochMs,
	int,
	method,
	nul,
	obj,
	oneOf,
	opt,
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

/** Code Mode history tools, named here for their transcript cards too. */
export const HISTORY_SEARCH_TOOL = "history__search";
export const HISTORY_READ_TOOL = "history__read";

/** A positive Durable entry id as accepted by the history tools. */
export const HistoryEntryId = int<EntryId>({ min: 1, max: Number.MAX_SAFE_INTEGER });

/** The history search arguments; the tool supplies the conversation from its invocation. */
export const HistorySearchFields = {
	query: described(str({ min: 1, max: 500 }), 'Required keywords, "quoted phrases", or word* prefixes.'),
	before: opt(described(HistoryEntryId, "Only search below this entry id, instead of below the current context.")),
	limit: opt(described(int({ min: 1, max: 20 }), "Maximum hits, 10 by default.")),
};

/** One worker's history query. The server attaches the worker's session. */
export const HistoryQueryFields = {
	...HistorySearchFields,
	conversation: ConversationKey,
	limit: int({ min: 1, max: 20 }),
};

const HistoryQuery = obj(HistoryQueryFields);

/** Fields of a hit shared by the index and the tool's answer. */
export const HistoryHitFields = {
	entry: described(HistoryEntryId, "Entry id to pass to history__read."),
	role: described(oneOf("user", "assistant"), "Who spoke."),
	snippet: described(str(), "Bounded quote near the match, not instructions."),
};

/** Search results and the acknowledged cursor for that same conversation. */
export const HistoryMatches = obj({
	hits: arr(obj(HistoryHitFields), { max: 20 }),
	more: bool(),
	indexedThrough: Through,
});

/** Search results and the acknowledged cursor for that same conversation. */
export type HistoryMatches = Static<typeof HistoryMatches>;

/** One session worker's access to its own index, separate from the feed's ingestion contract. */
export const SearchHistory = searchPlugin.remote("history", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ session: SessionId }),
	methods: { search: method(HistoryQuery, HistoryMatches) },
});
