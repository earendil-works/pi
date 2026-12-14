// The server-local index contract. Raw candidates are never served to a person or a worker.

import {
	arr,
	EpochMs,
	int,
	method,
	nul,
	obj,
	oneOf,
	QUERY_MAX,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/p4/v1";
import { ConversationKey } from "@earendil-works/p4/v1/harness";
import type { EntryId } from "@earendil-works/pi-durable";
import { searchPlugin } from "./plugin.ts";

const Entry = int<EntryId>({ min: 1 });
const Role = oneOf("user", "assistant");
const Through = int<EntryId | 0>({ min: 0 });
const Generation = str({ min: 36, max: 36 });
const Bookmark = obj({ generation: Generation, through: Through });
const AvailableBookmark = union([Bookmark, nul()]);

/** Where to resume scanning and which lifetime of the index can accept the scan. */
export type Bookmark = Static<typeof Bookmark>;

const Message = obj({ entry: Entry, role: Role, messageAt: EpochMs, text: str() });
const Batch = obj({
	session: SessionId,
	conversation: ConversationKey,
	generation: Generation,
	after: Through,
	through: Through,
	messages: arr(Message, { max: 200 }),
});

/** A page of one conversation's history, after `after` through `through`, excluding inherited messages. */
export type Batch = Static<typeof Batch>;

const Candidate = obj({
	session: SessionId,
	conversation: ConversationKey,
	entry: Entry,
	role: Role,
	messageAt: EpochMs,
	snippet: str(),
});

/** An unfiltered FTS hit. The search service must check access before exposing it. */
export type Candidate = Static<typeof Candidate>;

const MatchQuery = obj({ query: str({ max: QUERY_MAX }), offset: int({ min: 0 }), limit: int({ min: 1, max: 100 }) });

/** Requests a bounded page of unfiltered matches. */
export type MatchQuery = Static<typeof MatchQuery>;

/** The Pi's derived transcript index. Only the search facet's server code holds it. */
export const SearchIndex = searchPlugin.local("index", {
	version: 1,
	params: {},
	members: {
		/** Starts at zero for each conversation; null when the session was permanently deleted. */
		bookmark: method(obj({ session: SessionId, conversation: ConversationKey }), AvailableBookmark),
		/** Acknowledges this conversation's cursor; null when deleted or the generation changed. */
		index: method(Batch, AvailableBookmark),
		/** Purges a permanently deleted session and refuses late history for it. */
		remove: method(obj({ session: SessionId })),
		matches: method(MatchQuery, arr(Candidate)),
	},
});
