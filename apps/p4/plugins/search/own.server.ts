// The server-local index contract. Raw candidates are never served to a person or a worker.

import { arr, EpochMs, int, method, obj, oneOf, QUERY_MAX, SessionId, type Static, str } from "@earendil-works/p4/v1";
import { ConversationKey } from "@earendil-works/p4/v1/harness";
import type { EntryId } from "@earendil-works/pi-durable";
import { AvailableBookmark, BatchFields, TrimFields } from "./own.ts";
import { searchPlugin } from "./plugin.ts";

const Batch = obj({ session: SessionId, ...BatchFields });

/** A page of one conversation's history, after `after` through `through`, excluding inherited messages. */
export type Batch = Static<typeof Batch>;

const Candidate = obj({
	session: SessionId,
	conversation: ConversationKey,
	entry: int<EntryId>({ min: 1 }),
	role: oneOf("user", "assistant"),
	messageAt: EpochMs,
	snippet: str(),
});

/** An unfiltered FTS hit. The search service must check access before exposing it. */
export type Candidate = Static<typeof Candidate>;

const MatchQuery = obj({ query: str({ max: QUERY_MAX }), offset: int({ min: 0 }), limit: int({ min: 1, max: 100 }) });

/** Requests a bounded page of unfiltered matches. */
export type MatchQuery = Static<typeof MatchQuery>;

const Trim = obj({ session: SessionId, ...TrimFields });

/** A derived tail to discard if this is still the conversation's bookmark. */
export type Trim = Static<typeof Trim>;

/** The Pi's derived transcript index. Only the search facet's server code holds it. */
export const SearchIndex = searchPlugin.local("index", {
	// 2: `trim` removes a stale indexed tail without changing the on-disk format.
	version: 2,
	params: {},
	members: {
		/** Starts at zero for each conversation; null when the session was permanently deleted. */
		bookmark: method(obj({ session: SessionId, conversation: ConversationKey }), AvailableBookmark),
		/** Acknowledges this conversation's cursor; null when deleted or the generation changed. */
		index: method(Batch, AvailableBookmark),
		/** Fences old batches after discarding a tail no longer present in Durable. */
		trim: method(Trim, AvailableBookmark),
		/** Purges a permanently deleted session and refuses late history for it. */
		remove: method(obj({ session: SessionId })),
		/** Reads ranked candidates for server-side access checks. */
		matches: method(MatchQuery, arr(Candidate)),
	},
});
