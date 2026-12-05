// What the sessions plugin promises other plugins' server code (target §9): `SessionIndex`, the sessions there are as
// rows of their ids, a facade over the agent things' store (`store.ts`'s `index`): one session by id, and every session
// in id order, paged. The backup reads it (a report's session exists; the catch-up walks every session) without
// reaching the plugin's private store or starting a worker. Through `/v1/server`.

import { local, obj, queries, SessionId, type Static } from "@earendil-works/p4/v1";

/** A session as `SessionIndex` lists it: its id. */
export const SessionIndexRow = obj({ session: SessionId });

/** A session as `SessionIndex` lists it (see `SessionIndexRow`). */
export type SessionIndexRow = Static<typeof SessionIndexRow>;

/**
 * The sessions there are, archived ones too (each a session workspace with its agent thing): `one`, session `session`
 * if there is one; `all`, every session in id order (page through it: nothing caps it).
 */
export const SessionIndex = local("sessions.index", {
	version: 1,
	params: {},
	members: { sessions: queries(SessionIndexRow, { one: obj({ session: SessionId }), all: obj({}) }) },
});
