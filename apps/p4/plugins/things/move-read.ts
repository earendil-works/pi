// Reading and making a move from the page (target §8, "Moving a workspace"): a move's report and the kinds' options'
// offers for one destination, read through the parent's `Workspace` held for the call; the parent's reference with
// its Link members; whether a report takes nothing. What `MoveDialog` and `useMoveDrop` share. No component: the base
// bundle carries this file through `/v1/web`'s `useMoveDrop`.

import { type Context, forbidden, type Host, type P4Principal, type Reference, withTicks } from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";
import { type MoveOffer, type MoveOption, offersOf } from "./move-options.ts";
import type { MoveReport } from "./moves.ts";
import { Workspace } from "./workspace.ts";

/** One move: its workspace, the parent it is right below, its kind, and where it goes. */
export type MoveTarget = {
	readonly parent: string;
	readonly workspace: string;
	readonly kind: string;
	readonly to: string;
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
