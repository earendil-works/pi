// A session's inbox on the server: read as its Settings shows it (`inboxState`'s rule over the row the store keeps and
// whether the session is Private now), and written with whether it is Private as the writer read it. The one reader
// and writer of the store's inboxes: `SessionInbox` (`inbox-object.ts`), the facts and other plugins' server code
// (`contract.server.ts`) come through it.

import { type Ctx, invalid, type PiRoamPrincipal, type SessionId } from "@earendil-works/pi-roam/v1";
import type { Inbox, InboxState } from "./contract.ts";
import { A2AStore } from "./own.server.ts";
import { forgetRemoved } from "./removed.ts";
import { inboxState } from "./rules.ts";

/** Session `session`'s inbox as its Settings shows it, the session Private now when `isPrivate`. */
export async function inboxNow(session: SessionId, isPrivate: boolean, ctx: Ctx<PiRoamPrincipal>): Promise<InboxState> {
	const row = await (await ctx.get(A2AStore, {})).inboxOf({ session }, ctx);
	return inboxState(row ?? undefined, isPrivate);
}

/**
 * Sets session `session`'s inbox to `inbox`, the session Private now when `isPrivate`; answers it as shown then.
 * Refused, its row taken back, when the session was removed meanwhile (`forgetRemoved`).
 */
export async function inboxSet(
	session: SessionId,
	inbox: Inbox,
	isPrivate: boolean,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<InboxState> {
	await (await ctx.get(A2AStore, {})).setInbox({ session, inbox, whilePrivate: isPrivate }, ctx);
	if (await forgetRemoved([session], ctx)) throw invalid("args", `agent-to-agent: no live session ${session}`);
	return inboxState({ inbox, whilePrivate: isPrivate }, isPrivate);
}
