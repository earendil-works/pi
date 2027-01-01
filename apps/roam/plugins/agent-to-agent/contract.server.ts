// The agent to agent plugin's contract for other plugins' server code (`@earendil-works/pi-roam/v1/server/agent-to-agent`):
// a session's inbox set by the server code that made it (a bot's channel, a game lab), right after its make, as the
// session's Settings sets it, with whether the session is Private now.

import { type Ctx, method, obj, type PiRoamPrincipal, SessionId } from "@earendil-works/pi-roam/v1";
import { Inbox, InboxState } from "./contract.ts";
import { agentToAgentPlugin } from "./plugin.ts";

/** The sessions' inboxes for trusted server code: no caller is checked. */
export const SessionInboxes = agentToAgentPlugin.local("session-inboxes", {
	version: 1,
	params: {},
	members: {
		/** Sets live session `session`'s inbox; answers it as its Settings shows it then. Refused for no live session. */
		set: method(obj({ session: SessionId, inbox: Inbox }), InboxState),
	},
});

/**
 * Sets live session `session`'s inbox to `inbox` as trusted server code (`ctx` the server's: no caller is checked),
 * right after the code made the session; answers it as its Settings shows it then. Refused for no live session.
 */
export async function setSessionInbox(
	session: SessionId,
	inbox: Inbox,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<InboxState> {
	return (await ctx.get(SessionInboxes, {})).set({ session, inbox }, ctx);
}
