// Removal is final: a session removed for good takes its rows (`SessionRemoved`, the store's `forget`), and a write
// under way meanwhile must not bring one back. So every write that can make a row of a session (an inbox, a send's
// record, a grant) reads after its commit whether the sessions it named still exist (live or archived: archived ones
// keep theirs), and forgets those gone: the removal's commit comes before its cleanup, so a write after it sees it.

import type { Ctx, PiRoamPrincipal, SessionId } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { A2AStore } from "./own.server.ts";

/** Forgets those of `sessions` removed for good, read after a write naming them; answers whether any was. */
export async function forgetRemoved(sessions: readonly SessionId[], ctx: Ctx<PiRoamPrincipal>): Promise<boolean> {
	const found = await (await ctx.get(Things, {})).archivedOf({ workspaces: [...sessions] }, ctx);
	const removed = sessions.filter((session) => !found.some(({ workspace }) => workspace === session));
	if (removed.length === 0) return false;
	const store = await ctx.get(A2AStore, {});
	for (const session of removed) await store.forget({ session }, ctx);
	return true;
}
