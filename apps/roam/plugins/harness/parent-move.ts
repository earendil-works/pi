// A workspace's parent with Move, as the agents: what the `remove`, `archive` and `move` tools act through
// (`Workspace.removeWorkspace`, `Workspace.archiveWorkspace`, `Workspace.moveWorkspace`). Removing and archiving never
// take the agents' own session or a place on its path (`offOwnPath` first: their work would end); a move may (the
// subtree keeps its ids and the rows written in it, so their work goes on). A workspace they aren't present at is no
// place for them (one refusal, existing or not), Pi has no parent, and the parent's Move is theirs or the act is
// refused, naming the fix. An archived workspace is no place anyone can read: its parent is found by its id alone
// (`archivedParentWithMove`), for a restore and a remove.

import {
	ArchivedPlace,
	type Ctx,
	forbidden,
	type KindName,
	Locate,
	type LocateAnswer,
	NOT_ASKED,
	type PiRoamPrincipal,
	PlaceNeeds,
	type ThingId,
	type WithTicks,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { noPlace, RUNG_NAMES } from "./agent-make.ts";
import { unlessNotGiven } from "./get-thing.ts";
import { ROLE_FIX } from "./role-fix.ts";

/** What the agents do to a workspace through its parent, as the refusals name it. */
export type ParentAct = "remove" | "archive" | "restore" | "move";

/**
 * A workspace's parent's `Workspace` with Move, the parent's id, and the workspace's name (read before the act, for its
 * card).
 */
export type ParentMove = {
	readonly move: WithTicks<typeof Workspace, ["move"]>;
	readonly parent: WorkspaceId;
	readonly name: string;
};

/** Refuses `act` on `workspace` when it is the agents' own session `session` or a place on its path. */
export async function offOwnPath(
	workspace: WorkspaceId,
	session: WorkspaceId,
	act: ParentAct,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	const own = await located(session, undefined, ctx);
	if (own?.kind === "ready" && own.path.some((row) => row.workspace === workspace)) throw ownPath(act);
}

/**
 * Workspace `workspace`'s parent with Move, as the agents, to `act` on it; never a workspace they aren't present at, nor
 * Pi. Their own session's path is the caller's to refuse (`offOwnPath`).
 */
export async function parentWithMove(
	workspace: WorkspaceId,
	act: ParentAct,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<ParentMove> {
	const answer = await located(workspace, undefined, ctx);
	if (answer?.kind !== "ready" || answer.placement !== "workspace" || !answer.row.present) throw noPlace(workspace);
	const parent = answer.path.at(-2)?.workspace;
	if (parent === undefined) throw topless(act);
	return { move: await moveAt(parent, workspace, act, ctx), parent, name: answer.row.name };
}

/**
 * Archived workspace `workspace`'s parent with Move, as the agents, to `act` on it (`ArchivedPlace`): only where an
 * archive list would show it to them; `undefined` for every other case (live, inside an archived one, gone, never
 * theirs), the caller's to refuse.
 */
export async function archivedParentWithMove(
	workspace: WorkspaceId,
	act: ParentAct,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<ParentMove | undefined> {
	const place = await unlessNotGiven(ctx.get(ArchivedPlace, { workspace }));
	if (place === undefined) return undefined;
	// Read together, while admitted: a restore meanwhile empties both.
	const parent = place.parent.value;
	const name = place.name.value;
	return { move: await moveAt(parent, workspace, act, ctx), parent, name };
}

/** Workspace `parent`'s `Workspace` with Move, as the agents, to `act` on `target` there; else the refusal. */
export async function moveAt(
	parent: WorkspaceId,
	target: string,
	act: ParentAct,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<ParentMove["move"]> {
	const move = withTicks(await unlessNotGiven(ctx.get(Workspace, { workspace: parent })), "move");
	if (move === undefined) throw mayNot(act, target);
	return move;
}

/**
 * Refuses `act` on `thing` of `kind` while the kind asks more of the agents at `workspace` than their role there gives
 * (its `placeAtLeast`: a tool set or a setting, which takes Admin of agents to make and so to take away).
 */
export async function reachesKind(
	workspace: WorkspaceId,
	{ thing, kind }: { readonly thing: ThingId; readonly kind: KindName },
	act: ParentAct,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	const needs = (await ctx.get(PlaceNeeds, { workspace, kind })).needs.value;
	if (needs !== null)
		throw forbidden(
			`you may not ${act} ${thing}: a thing of its kind needs ${RUNG_NAMES[needs]} of agents at ${workspace} (${ROLE_FIX})`,
		);
}

/** Where `thing` (none: the workspace itself) sits as the agents see it from `at`; `undefined` when not given. */
export async function located(
	at: WorkspaceId,
	thing: ThingId | undefined,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<LocateAnswer | undefined> {
	const params = { ...NOT_ASKED, workspace: at, ...(thing === undefined ? {} : { thing }) };
	return (await unlessNotGiven(ctx.get(Locate, params)))?.located.value;
}

/** The refusal of `act` where the agents' role gives no Move. */
export function mayNot(act: ParentAct, target: string): Error {
	return forbidden(`you may not ${act} ${target}: your role where it lives gives no Move (${ROLE_FIX})`);
}

/** The refusal of `act` on Pi, which lives in no place. */
function topless(act: ParentAct): Error {
	return forbidden(`you can't ${act} the root: it is the top of every place`);
}

/** The refusal of `act` on the agents' own session or a place on its path. */
function ownPath(act: ParentAct): Error {
	return forbidden(`you can't ${act} your own session or a place above it`);
}
