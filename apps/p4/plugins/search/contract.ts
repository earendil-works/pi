// The person's search of session transcripts. Raw index data is not part of this contract.

import {
	arr,
	EpochMs,
	int,
	KindName,
	lit,
	method,
	obj,
	oneOf,
	PersonId,
	QUERY_MAX,
	Server,
	SessionId,
	type Static,
	str,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { ConversationKey } from "@earendil-works/p4/v1/harness";
import type { EntryId } from "@earendil-works/pi-durable";
import { searchPlugin } from "./plugin.ts";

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
