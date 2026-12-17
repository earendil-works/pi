// The server checks the target of a role request on the asking session's path.

import { invalid, type WorkspaceId } from "@earendil-works/p4/v1";
import type { Asks } from "./access-rules.ts";
import type { Party } from "./contract.ts";
import { isLive } from "./tree.ts";

export { AskRole, RoleRequestAnswer, RoleRequestWhy } from "./request-builtins.ts";

/** Refuses a target that is not a live strict ancestor of the asking session. */
export function roleRequestPath(asks: Asks, agents: Extract<Party, { kind: "agent" }>, workspace: WorkspaceId): void {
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
