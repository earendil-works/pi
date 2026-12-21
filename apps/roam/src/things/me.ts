// Who the caller is (`Me`, target §18's `useMe`): a person with their name and owner flag now, read live from the
// things store, or a session's agent as itself. Data only: every host imports it.

import { bool, lit, obj, PersonId, Server, SessionId, type Static, str, union } from "@earendil-works/pi-roam/v1";
import { thingsPlugin } from "./plugin.ts";

/** The caller: a person (id, name now, whether they are an owner), or a session's agent. */
export const MeValue = union([
	obj({ kind: lit("person"), person: PersonId, name: str(), owner: bool() }),
	obj({ kind: lit("agent"), session: SessionId }),
]);

/** The caller (see `MeValue`). */
export type MeValue = Static<typeof MeValue>;

/** The caller, for themselves: one object per caller; the server holds none. */
export const Me = thingsPlugin.remote("me", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	state: { me: MeValue },
});
