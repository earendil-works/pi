// The server checks for granting a role on the asking session's path.

import { invalid, str, type WorkspaceId } from "@earendil-works/p4/v1";
import type { Asks } from "./access-rules.ts";
import type { Party } from "./contract.ts";
import type { RoleRequestAnswer } from "./request-builtins.ts";
import { reaches } from "./rungs.ts";
import { isLive } from "./tree.ts";

export { AskRole, RoleRequestAnswer } from "./request-builtins.ts";

export const RoleRequestWhy = str({ min: 1, max: 500 });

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
