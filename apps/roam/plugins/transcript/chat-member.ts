// Chat availability in a session. Share names parties, not permissions: a person's effective Send can differ from
// their group's. Ask for one person at a time without sending the group's roster to the page.

import { bool, GroupId, int, nul, obj, PersonId, Server, SessionId, ThingId, union } from "@earendil-works/pi-roam/v1";
import { transcriptPlugin } from "./plugin.ts";

/** No group: a person listed directly. */
export const NO_GROUP = "" as GroupId;

/** The reader's Share row at `row`: the person there, or member `index` of the group there. */
export const ChatMember = transcriptPlugin.remote("chat-member", {
	version: 1,
	params: {
		session: SessionId,
		thing: ThingId,
		row: int({ min: 0 }),
		group: GroupId,
		index: int({ min: 0 }),
	},
	hostAddress: () => Server(),
	admission: obj({ member: union([PersonId, nul()]), size: int({ min: 0 }) }),
	state: { result: obj({ sends: bool(), size: int({ min: 0 }) }) },
});
