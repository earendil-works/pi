// Where a session's conversations work, as a terminal opens there: read from the session's agent thing (its
// conversations as the worker reported them, each with its location; the session's own location for a conversation
// not reported yet) as the caller, who is present in the session. A person's terminal opens where a conversation
// works; an agent's on a machine one of the session's conversations works on.

import { type Ctx, forbidden, type P4Principal, type SessionId, until } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import type { ConversationKey, Location } from "@earendil-works/p4/v1/harness";
import { callerKey, SessionAccess } from "@earendil-works/p4/v1/server";
import { AgentKind } from "@earendil-works/p4/v1/sessions";
import { messages } from "./messages.ts";

/** Where session `session`'s conversations work now: each reported one's location, and the session's own. */
export type SessionLocations = {
	/** The session's main conversation (its agent thing's `main`; `null`: none named yet). */
	readonly main: ConversationKey | null;
	readonly conversations: ReadonlyMap<ConversationKey, Location | null>;
	/** Where a conversation works that follows the session (`null`: nowhere). */
	readonly session: Location | null;
};

/** Where `session`'s conversations work, read as the caller of `ctx`. */
export async function sessionLocations(session: SessionId, ctx: Ctx<P4Principal>): Promise<SessionLocations> {
	// The principal of a call that reached an admitted object.
	const principal = ctx.principal as P4Principal;
	const access = await ctx.get(SessionAccess, { session, callerKey: callerKey(principal) });
	try {
		const answer = await until(access.answer, (value) => value !== undefined, ctx);
		if (answer === null) throw notLetIn(session);
		const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: answer.agentThing });
		try {
			const { rows } = await until(agent.conversations, (value) => value !== undefined, ctx);
			const own = await until(agent.location, (value) => value !== undefined, ctx);
			const main = await until(agent.main, (value) => value !== undefined, ctx);
			return {
				main,
				conversations: new Map(rows.map(({ conversation, location }) => [conversation, location])),
				session: own,
			};
		} finally {
			agent.release();
		}
	} finally {
		access.release();
	}
}

/** Where `conversation` (the main one when left out) works: its reported location, else the session's. */
export function locationOf(locations: SessionLocations, conversation: ConversationKey | undefined): Location | null {
	const key = conversation ?? locations.main;
	return key !== null && locations.conversations.has(key)
		? (locations.conversations.get(key) ?? null)
		: locations.session;
}

/** Whether a conversation of the session (or the session itself) works on `machine`. */
export function worksOn(locations: SessionLocations, machine: MachineId): boolean {
	if (locations.session?.machine === machine) return true;
	for (const location of locations.conversations.values()) if (location?.machine === machine) return true;
	return false;
}

/** The refusal of a caller the session's agent thing doesn't let in. */
function notLetIn(session: SessionId) {
	return forbidden(`terminals: the caller is not let in on session ${session}'s agents`, {
		message: messages.message("notWorkedOn"),
	});
}
