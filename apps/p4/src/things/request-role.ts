// The internal role request and the rules for granting only on a session's path.

import { invalid, obj, type Static, str, WorkspaceId } from "@earendil-works/p4/v1";
import type { Asks } from "./access-rules.ts";
import type { Party } from "./contract.ts";
import { thingsPlugin } from "./plugin.ts";
import { admin, Rung, reaches } from "./rungs.ts";
import { isLive } from "./tree.ts";

const Input = obj({ role: Rung });
export const RoleRequestWhy = str({ min: 1, max: 500 });
export const RoleRequestAnswer = obj({ workspace: WorkspaceId, role: Rung });
export type RoleRequestAnswer = Static<typeof RoleRequestAnswer>;

/** A role ask closes on the first answer or decline, with the ordinary seven-day lifetime. */
export const AskRole = thingsPlugin.request("role", {
	version: 1,
	input: Input,
	answer: RoleRequestAnswer,
	answeredBy: { atLeast: admin },
	raisedBy: "agents",
	workerRaise: true,
	describe: ({ role }) => `Role for an agent: ${role}`,
});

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

/** An ask gives new authority; it does not replace a role the agents already hold at the chosen rung or higher. */
export function checkRoleRequestRung(asks: Asks, agents: AgentParty, { workspace, role }: RoleRequestAnswer): void {
	const held = asks.roleAt(asks.who(agents), workspace).role;
	if (held !== "none" && reaches(held, role))
		throw invalid("args", "The asking agents already hold that rung in the workspace.");
}
