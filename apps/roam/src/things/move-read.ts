// Making a move from the page (target §8, "Moving a workspace"): the move itself through the parent's `Workspace` held
// for the call (a thing's through the destination's); the reference with its Move members; whether a report takes
// nothing; and where a workspace may go, the dialog's picker's rule. No component, in the base's page code (`useMove`).

import {
	type Context,
	forbidden,
	type Host,
	type PiRoamPrincipal,
	type Reference,
	type ThingId,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import type { MoveReport } from "./moves.ts";
import { Workspace } from "./workspace.ts";

/** Moves `workspace` from right below `parent` to right below `to` through `parent`'s `Workspace`, held for it. */
export async function moveFrom(
	host: Host<PiRoamPrincipal>,
	{
		parent,
		workspace,
		to,
	}: { readonly parent: WorkspaceId; readonly workspace: WorkspaceId; readonly to: WorkspaceId },
	context: Context,
): Promise<void> {
	const ref = await host.get(Workspace, { workspace: parent }, context);
	try {
		await moveIn(ref).moveWorkspace({ workspace, to }, context);
	} finally {
		ref.release();
	}
}

/** Moves `thing`, living in `from`, to `to` through `to`'s `Workspace` (`moveThing`: Move at both ends, Share's check on it), held for it. */
export async function moveThingTo(
	host: Host<PiRoamPrincipal>,
	{ thing, from, to }: { readonly thing: ThingId; readonly from: WorkspaceId; readonly to: WorkspaceId },
	context: Context,
): Promise<void> {
	const ref = await host.get(Workspace, { workspace: to }, context);
	try {
		await moveIn(ref).moveThing({ thing, from }, context);
	} finally {
		ref.release();
	}
}

/**
 * Whether workspace `moved.workspace`, right below `moved.parent`, may go into `destination`, as a level's row shows
 * it: Move there, a workspace holding workspaces (`leaf` false: the server's catalog decides, a kind no plugin
 * registers holding none), not where it is now, never itself. Whether the destination is below the moved workspace the
 * picker answers itself (the dialog's levels never enter it); the rest the move's own check refuses (its report says
 * so).
 */
export function mayGo(
	moved: { readonly workspace: WorkspaceId; readonly parent: WorkspaceId },
	destination: { readonly workspace: WorkspaceId; readonly leaf: boolean; readonly move: boolean },
): boolean {
	return (
		destination.move &&
		!destination.leaf &&
		destination.workspace !== moved.parent &&
		destination.workspace !== moved.workspace
	);
}

/**
 * `ref` with its Move members (`moveWorkspace`, `moveThing`), or the refusal the server would answer without Move
 * there: the reference grants a member only with its tick.
 */
export function moveIn(ref: Reference<typeof Workspace>) {
	const moving = withTicks(ref, "move");
	if (moving === undefined) {
		throw forbidden("things: no Move where it is now", { message: messages.message("mayNotMoveWorkspace") });
	}
	return moving;
}

/** Whether `report` takes nothing (no option offers aside): the dialog says nothing is lost. */
export function takesNothing(report: MoveReport): boolean {
	return (
		report.things.length === 0 &&
		report.unseenThings === 0 &&
		report.parties.length === 0 &&
		report.unseenParties === 0 &&
		report.groupUses.roles + report.groupUses.invites === 0 &&
		report.choices.length === 0
	);
}
