// A workspace's parent with Move, as the agents: what the `remove` and `archive` tools act through
// (`Workspace.removeWorkspace`, `Workspace.archiveWorkspace`). Never the agents' own session or a place on its path; a
// workspace they aren't present at is no place for them (one refusal, existing or not), and the parent's Move is
// theirs or the act is refused, naming the fix.

import {
	type Ctx,
	forbidden,
	Locate,
	type LocateAnswer,
	NOT_ASKED,
	type P4Principal,
	type ThingId,
	type WithTicks,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import { noPlace } from "./agent-make.ts";
import { unlessNotGiven } from "./get-thing.ts";

/** What the agents do to a workspace through its parent, as the refusals name it. */
export type ParentAct = "remove" | "archive" | "restore";

/** A workspace's parent's `Workspace` with Move, and the workspace's name (read before the act, for its card). */
export type ParentMove = { readonly move: WithTicks<typeof Workspace, ["move"]>; readonly name: string };

/**
 * Workspace `workspace`'s parent with Move, as the agents, to `act` on it; never `session` or a place on its path, nor a
 * workspace they aren't present at.
 */
export async function parentMove(
	workspace: WorkspaceId,
	session: WorkspaceId,
	act: ParentAct,
	ctx: Ctx<P4Principal>,
): Promise<ParentMove> {
	const own = await located(session, undefined, ctx);
	if (own?.kind === "ready" && own.path.some((row) => row.workspace === workspace)) throw ownPath(act);
	const answer = await located(workspace, undefined, ctx);
	if (answer?.kind !== "ready" || answer.placement !== "workspace" || !answer.row.present) throw noPlace(workspace);
	// Pi has no parent: it is on every session's path, refused above.
	const parent = answer.path.at(-2)!;
	return { move: await moveAt(parent.workspace, workspace, act, ctx), name: answer.row.name };
}

/** Workspace `parent`'s `Workspace` with Move, as the agents, to `act` on `target` there; else the refusal. */
export async function moveAt(
	parent: WorkspaceId,
	target: string,
	act: ParentAct,
	ctx: Ctx<P4Principal>,
): Promise<ParentMove["move"]> {
	const move = withTicks(await unlessNotGiven(ctx.get(Workspace, { workspace: parent })), "move");
	if (move === undefined) throw mayNot(act, target);
	return move;
}

/** Where `thing` (none: the workspace itself) sits as the agents see it from `at`; `undefined` when not given. */
export async function located(
	at: WorkspaceId,
	thing: ThingId | undefined,
	ctx: Ctx<P4Principal>,
): Promise<LocateAnswer | undefined> {
	const params = { ...NOT_ASKED, workspace: at, ...(thing === undefined ? {} : { thing }) };
	return (await unlessNotGiven(ctx.get(Locate, params)))?.located.value;
}

/** The refusal of `act` where the agents' role gives no Move. */
export function mayNot(act: ParentAct, target: string): Error {
	return forbidden(`you may not ${act} ${target}: your role where it lives gives no Move (ask a person)`);
}

/** The refusal of `act` on the agents' own session or a place on its path. */
function ownPath(act: ParentAct): Error {
	return forbidden(`you can't ${act} your own session or a place above it`);
}
