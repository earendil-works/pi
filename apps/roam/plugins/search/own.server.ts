// The server-local index contract. Raw candidates are never served to a person or a worker.

import { arr, int, method, obj, QUERY_MAX, SessionId, type Static, str } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { HistoryMatches, HistoryQueryFields, MatchFields } from "./contract.ts";
import { AvailableBookmark, BatchFields, TrimFields } from "./own.ts";
import { searchPlugin } from "./plugin.ts";

const Batch = obj({ session: SessionId, ...BatchFields });

/** A page of one conversation's history, after `after` through `through`, excluding inherited messages. */
export type Batch = Static<typeof Batch>;

const Candidate = obj(MatchFields);

/** An unfiltered FTS hit. The search service must check access before exposing it. */
export type Candidate = Static<typeof Candidate>;

const Query = str({ max: QUERY_MAX });
const MatchLimit = int({ min: 1, max: 100 });
const MatchQuery = obj({ query: Query, offset: int({ min: 0 }), limit: MatchLimit });

const VisibleMatchQuery = obj({ query: Query, sessions: arr(SessionId), limit: MatchLimit });

/** A bounded ranked read of sessions the caller may see. */
export type VisibleMatchQuery = Static<typeof VisibleMatchQuery>;

/** Requests a bounded page of unfiltered matches. */
export type MatchQuery = Static<typeof MatchQuery>;

const Trim = obj({ session: SessionId, ...TrimFields });

/** A derived tail to discard if this is still the conversation's bookmark. */
export type Trim = Static<typeof Trim>;

const HistoryQuery = obj({ session: SessionId, ...HistoryQueryFields });

/** A bounded history search of the session and conversation chosen by the worker. */
export type HistoryQuery = Static<typeof HistoryQuery>;

/** The Pi's derived transcript index. Only the search facet's server code holds it. */
export const SearchIndex = searchPlugin.local("index", {
	// 2: `trim`. 3: `matchingSessions` and `visibleMatches`. 4: `history` for Code Mode. 5: `history`'s fields
	// undescribed (the context tools describe them).
	version: 5,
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
		/** Finds which sessions have messages matching the query, without ranking or reading snippets. */
		matchingSessions: method(obj({ query: Query }), arr(SessionId)),
		/** Ranks matching messages and limits the result only within these sessions. */
		visibleMatches: method(VisibleMatchQuery, arr(Candidate)),
		/** Ranks earlier matches in one conversation and reports its acknowledged scan bound. */
		history: method(HistoryQuery, HistoryMatches),
	},
});
