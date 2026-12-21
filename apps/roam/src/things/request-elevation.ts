// Where an agents' elevation may be asked and granted (target §11, "Elevations"): at the asking session or a workspace
// above it, the grant at the asked place or one between it and the session (narrower), all live.

import { invalid, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { Asks } from "./access-rules.ts";
import type { Party } from "./contract.ts";
import { isLive } from "./tree.ts";

export { AskElevation, ElevationAnswer, ElevationInput, ElevationWhy } from "./request-builtins.ts";

/** Refuses an ask at a place that is not the live asking session or a live workspace above it. */
export function elevationAskPath(asks: Asks, agents: Extract<Party, { kind: "agent" }>, workspace: WorkspaceId): void {
	if (!onPath(asks, agents, workspace))
		throw invalid("args", "things: an elevation is asked at the asking session or a workspace above it");
}

/**
 * Refuses a grant at `chosen` unless it is `asked` or a workspace between it and the asking session (its path below
 * `asked`), all live.
 */
export function elevationGrantPath(
	asks: Asks,
	agents: Extract<Party, { kind: "agent" }>,
	asked: WorkspaceId,
	chosen: WorkspaceId,
): void {
	const above = asks.reads.workspaces.get({ workspace: asked });
	const line = asks.reads.workspaces.get({ workspace: chosen });
	if (
		!onPath(asks, agents, asked) ||
		!onPath(asks, agents, chosen) ||
		above === undefined ||
		line === undefined ||
		!line.pathText.startsWith(above.pathText)
	)
		throw invalid("args", "things: an elevation is granted at the asked place or one between it and the session");
}

/** Whether `workspace` is the live asking session or a live workspace above it. */
function onPath(asks: Asks, agents: Extract<Party, { kind: "agent" }>, workspace: WorkspaceId): boolean {
	const session = asks.reads.workspaces.get({ workspace: agents.session });
	const target = asks.reads.workspaces.get({ workspace });
	return (
		session !== undefined &&
		target !== undefined &&
		asks.catalog().workspaceKind(session.kind)?.agent === true &&
		session.pathText.startsWith(target.pathText) &&
		isLive(asks.reads, agents.session)
	);
}
