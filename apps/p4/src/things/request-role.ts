// The internal role request and the rules for granting only on a session's path.

import { type Ctx, forbidden, invalid, obj, type P4Principal, type Static, WorkspaceId } from "@earendil-works/p4/v1";
import type { Asks } from "./access-rules.ts";
import { type RoleRequestRaise, ThingsStore } from "./contract.server.ts";
import type { Party } from "./contract.ts";
import { messages } from "./messages.ts";
import { thingsPlugin } from "./plugin.ts";
import type { SessionRequestReceipt } from "./request-contract.ts";
import { admin, participant, Rung, reaches } from "./rungs.ts";
import { isLive } from "./tree.ts";

const Input = obj({ role: Rung });
export const RoleRequestAnswer = obj({ workspace: WorkspaceId, role: Rung });
export type RoleRequestAnswer = Static<typeof RoleRequestAnswer>;

/** A role ask closes on the first answer or decline, with the ordinary seven-day lifetime. */
export const AskRole = thingsPlugin.request("role", {
	version: 1,
	input: Input,
	answer: RoleRequestAnswer,
	answeredBy: { atLeast: admin },
	raisedBy: "agents",
	describe: ({ role }) => `Role for an agent: ${role}`,
});

/** Uses the authenticated worker in the serving context, never a beneficiary supplied with the ask. */
export async function raiseRoleRequestFromWorker(
	ask: Static<typeof RoleRequestRaise>,
	ctx: Ctx<P4Principal>,
): Promise<SessionRequestReceipt> {
	const worker = ctx.principal;
	if (worker?.kind !== "worker")
		throw forbidden("things: only a session's worker may ask for a role", { message: messages.message("notGiven") });
	const store = await ctx.get(ThingsStore, {});
	return store.raiseRoleRequest({ session: worker.session, ask }, ctx);
}

/** Refuses a target that is not a live strict ancestor of the asking session. */
export function roleRequestPath(asks: Asks, agents: AgentParty, workspace: WorkspaceId): void {
	const session = asks.reads.workspaces.get({ workspace: agents.session });
	const target = asks.reads.workspaces.get({ workspace });
	if (
		session === undefined ||
		target === undefined ||
		asks.catalog().workspaceKind(session.kind)?.agent !== true ||
		workspace === agents.session ||
		!session.pathText.startsWith(target.pathText) ||
		!isLive(asks.reads, agents.session)
	)
		throw invalid("args", "A role request must name a workspace above the asking session.");
}

type AgentParty = Extract<Party, { kind: "agent" }>;

/** Raising needs a live asking agent, but no role at the target. */
export function checkRoleRequestRaise(asks: Asks, agents: AgentParty, ask: RoleRequestAnswer): void {
	const own = asks.roleAt(asks.who(agents), agents.session).role;
	if (own === "none" || !reaches(own, participant))
		throw forbidden("things: the asking session is unavailable", { message: messages.message("notGiven") });
	roleRequestPath(asks, agents, ask.workspace);
	checkRoleRequestRung(asks, agents, ask);
}

/** An ask gives new authority; it does not replace a role the agents already hold at the chosen rung or higher. */
export function checkRoleRequestRung(asks: Asks, agents: AgentParty, { workspace, role }: RoleRequestAnswer): void {
	const held = asks.roleAt(asks.who(agents), workspace).role;
	if (held !== "none" && reaches(held, role))
		throw invalid("args", "The asking agents already hold that rung in the workspace.");
}
