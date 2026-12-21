// The agent to agent plugin's contract for other plugins' server code (`@earendil-works/pi-roam/v1/server/agent-to-agent`):
// a session's inbox set by the server code that made it (a bot's channel, a game lab), right after its make, as the
// session's Settings sets it, with whether the session is Private now.

import { type Ctx, invalid, type PiRoamPrincipal, type SessionId } from "@earendil-works/pi-roam/v1";
import type { Inbox, InboxState } from "./contract.ts";
import { sessionNow } from "./facts.ts";
import { inboxSet } from "./inbox.ts";

/**
 * Sets live session `session`'s inbox to `inbox` as trusted server code (`ctx` the server's: no caller is checked),
 * right after the code made the session; answers it as its Settings shows it then. Refused for no live session.
 */
export async function setSessionInbox(
	session: SessionId,
	inbox: Inbox,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<InboxState> {
	const live = await sessionNow(session, ctx);
	if (live === undefined) throw invalid("args", `agent-to-agent: no live session ${session}`);
	return inboxSet(session, inbox, live.private, ctx);
}
