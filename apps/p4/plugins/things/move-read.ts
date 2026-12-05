// Reading and making a move from the page (target §8, "Moving a workspace"): a move's report and the kinds' options'
// offers for one destination, read through the parent's `Workspace` held for the call; the move itself the same way;
// the parent's reference with its Link members; whether a report takes nothing; and where a workspace may go, the one
// rule the dialog's picker and the drag helper share. No component: the base bundle carries this file through
// `/v1/web`'s `useMoveDrop` and `useWorkspaceDrag`.

import {
	type Context,
	forbidden,
	type Host,
	type KindName,
	type P4Principal,
	type Reference,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import type { WorkspaceKindView } from "./kinds-view.ts";
import { messages } from "./messages.ts";
import { type MoveOffer, type MoveOption, offersOf } from "./move-options.ts";
import type { MoveReport } from "./moves.ts";
import { Workspace } from "./workspace.ts";

/** One move: its workspace, the parent it is right below, its kind, and where it goes. */
export type MoveTarget = {
	readonly parent: WorkspaceId;
	readonly workspace: WorkspaceId;
	readonly kind: KindName;
	readonly to: WorkspaceId;
};

/** A move's report and its options' offers, read for one destination. */
export type ReadMove = { readonly kind: "ready"; readonly report: MoveReport; readonly offers: readonly MoveOffer[] };

/** Reads a move's report through `parent`'s `Workspace` (held for the call) and the options' offers. */
export async function readMove(
	host: Host<P4Principal>,
	options: readonly MoveOption[],
	{ parent, workspace, kind, to }: MoveTarget,
	context: Context,
): Promise<ReadMove> {
	const ref = await host.get(Workspace, { workspace: parent }, context);
	try {
		const report = await linkIn(ref).moveReport({ workspace, to }, context);
		const offers = await offersOf(options, { workspace, kind, to, host }, context);
		return { kind: "ready", report, offers };
	} finally {
		ref.release();
	}
}

/** Moves `workspace` from right below `parent` to right below `to` through `parent`'s `Workspace`, held for it. */
export async function moveFrom(
	host: Host<P4Principal>,
	{
		parent,
		workspace,
		to,
	}: { readonly parent: WorkspaceId; readonly workspace: WorkspaceId; readonly to: WorkspaceId },
	context: Context,
): Promise<void> {
	const ref = await host.get(Workspace, { workspace: parent }, context);
	try {
		await linkIn(ref).moveWorkspace({ workspace, to }, context);
	} finally {
		ref.release();
	}
}

/**
 * Whether a workspace of kind `moved.kind` right below `moved.parent` may go into `destination` (of kind
 * `destination.kind`, the reader holding Link there when `destination.link`), by the page's workspace kinds `kinds`:
 * Link there, not where it is now, a kind holding workspaces that the moved kind's `madeIn` names. Whether the
 * destination is the moved workspace or below it each picker answers itself (the dialog's levels never enter it; a
 * drag target carries its path).
 */
export function mayGo(
	kinds: Readonly<Record<string, Pick<WorkspaceKindView, "leaf" | "madeIn">>>,
	moved: { readonly kind: KindName; readonly parent: WorkspaceId },
	destination: { readonly workspace: WorkspaceId; readonly kind: KindName; readonly link: boolean },
): boolean {
	const holds = kinds[destination.kind];
	const madeIn = kinds[moved.kind]?.madeIn;
	return (
		destination.link &&
		destination.workspace !== moved.parent &&
		holds !== undefined &&
		!holds.leaf &&
		(madeIn === undefined || madeIn.includes(destination.kind))
	);
}

/**
 * `ref` with its Link members (`moveWorkspace`, `moveReport`), or the refusal the server would answer without Link
 * there: the reference grants a member only with its tick.
 */
export function linkIn(ref: Reference<typeof Workspace>) {
	const linked = withTicks(ref, "link");
	if (linked === undefined) {
		throw forbidden("things: no Link where it is now", { message: messages.message("mayNotMoveWorkspace") });
	}
	return linked;
}

/** Whether `report` takes nothing (no option offers aside): a drop then moves at once. */
export function takesNothing(report: MoveReport): boolean {
	return (
		report.things.length === 0 &&
		report.unseenThings === 0 &&
		report.parties.length === 0 &&
		report.unseenParties === 0 &&
		report.groupUses.members + report.groupUses.ticks + report.groupUses.invites === 0 &&
		report.choices.length === 0
	);
}
