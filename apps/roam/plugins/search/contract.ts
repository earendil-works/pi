// The person's search of session transcripts, and a session worker's search of its own conversations' history (the
// context tools' `search`). Raw index data is not part of this contract.

import type { EntryId } from "@earendil-works/pi-durable";
import {
	arr,
	bool,
	EpochMs,
	int,
	KindName,
	lit,
	method,
	obj,
	oneOf,
	opt,
	PersonId,
	QUERY_MAX,
	Server,
	SessionId,
	type Static,
	str,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { searchPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations.
export { messages } from "./messages.ts";

/** Current session metadata, independent of the indexed text. */
export const SearchPlace = obj({
	title: str(),
	path: arr(obj({ workspace: WorkspaceId, kind: KindName, name: str() })),
	placement: obj({ kind: lit("live") }),
});

/** Current session metadata, with only permitted ancestor names in its path. */
export type SearchPlace = Static<typeof SearchPlace>;

/** The exact stored entry a match represents, plus its message time and snippet. */
export const MatchFields = {
	session: SessionId,
	conversation: ConversationKey,
	entry: int<EntryId>({ min: 1 }),
	role: oneOf("user", "assistant"),
	messageAt: EpochMs,
	snippet: str(),
};

const SearchHit = obj({ ...MatchFields, place: SearchPlace });

/** A result addresses the exact committed transcript entry. */
export type SearchHit = Static<typeof SearchHit>;

const SearchQuery = obj({ query: str({ max: QUERY_MAX }), limit: int({ min: 1, max: 100 }) });

/** The search terms and maximum number of accessible matches to return. */
export type SearchQuery = Static<typeof SearchQuery>;

/** Searches message text only, as the person holding this object, without reaching a worker. */
export const SessionSearch = searchPlugin.remote("sessions", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ person: PersonId }),
	methods: { search: method(SearchQuery, arr(SearchHit)) },
});

/** A Durable entry id of a conversation's history, as a history search takes and answers it. */
export const HistoryEntryId = int<EntryId>({ min: 1, max: Number.MAX_SAFE_INTEGER });

/**
 * The fields of one worker's search of one of its session's conversations: every term of `query` required, only
 * entries below `before` (none: all), at most `limit` hits. The server attaches the worker's session.
 */
export const HistoryQueryFields = {
	query: str({ min: 1, max: 500 }),
	before: opt(HistoryEntryId),
	conversation: ConversationKey,
	limit: int({ min: 1, max: 20 }),
};

/** A history search (see `HistoryQueryFields`). */
export const HistoryQuery = obj(HistoryQueryFields);

/** A history search (see `HistoryQuery`). */
export type HistoryQuery = Static<typeof HistoryQuery>;

/** One hit of a history search: the entry, who spoke, a bounded quote near the match. */
export const HistoryHit = obj({ entry: HistoryEntryId, role: oneOf("user", "assistant"), snippet: str() });

/**
 * A history search's hits, best first; whether more matched past the limit; and how far the index scanned the
 * conversation (`indexedThrough`: an entry id, 0 for none), so the caller tells "no match" from "not indexed yet".
 */
export const HistoryMatches = obj({
	hits: arr(HistoryHit, { max: 20 }),
	more: bool(),
	indexedThrough: int<EntryId | 0>({ min: 0 }),
});

/** A history search's answer (see `HistoryMatches`). */
export type HistoryMatches = Static<typeof HistoryMatches>;

/** A session worker's search of its own session's history (the index it feeds; only a worker may hold it). */
export const SearchHistory = searchPlugin.remote("history", {
	// 2: served through the public contract, its fields no longer described.
	version: 2,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ session: SessionId }),
	methods: { search: method(HistoryQuery, HistoryMatches) },
});
