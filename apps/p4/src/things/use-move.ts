// A move from the page (target §8, "Moving a workspace"), asked of the base: where what is moved may go (the move
// dialog's picker's rule), what moving a workspace to one destination would take with the options' offers, and the
// move itself, through the `Workspace` the server checks it in. A page asks; it never recomputes the rule.

import type { Context, KindName, P4Principal, WorkspaceId } from "@earendil-works/p4/v1";
import { type Owned, useHeld, useHost, useRegistry } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { NO_READ } from "../api/v1/web/access.ts";
import type { Moving } from "./contract.web.ts";
import { ThingKindsView } from "./kinds-view.ts";
import { type MoveOffer, MoveOptions } from "./move-options.ts";
import { mayGo, moveFrom, moveThingTo, readMove, takesNothing } from "./move-read.ts";
import type { MoveReport } from "./moves.ts";
import { Workspace } from "./workspace.ts";

/** A destination as a picker's row names it: its id, its kind, whether the reader has Move there. */
export type MoveDestination = { readonly workspace: WorkspaceId; readonly kind: KindName; readonly move: boolean };

/**
 * What moving to one destination would take (`report`: always nothing for a thing, which takes nothing with it), the
 * move options' offers there, and whether it takes nothing at all (`takesNothing`: the dialog says nothing is lost).
 */
export type MoveRead = {
	readonly report: MoveReport;
	readonly offers: readonly MoveOffer[];
	readonly takesNothing: boolean;
};

/** A move of one workspace or thing, as `useMove` offers it. */
export type Move = {
	/**
	 * Whether the page's workspace kinds and the move options are read (and a workspace's parent's hold answered):
	 * `check` and `read` answer only then.
	 */
	readonly ready: boolean;
	/**
	 * The held object a workspace's move and read go through, its parent's `Workspace`, for the caller's action to name
	 * (`useAction(move.owner)`, so the parent stays held while a call is out); none for a thing's move, which goes
	 * through the destination's, known only at the call.
	 */
	readonly owner: Owned | undefined;
	/**
	 * Whether `destination` may take what is moved: a workspace of a registered kind into a workspace kind holding
	 * workspaces, with Move there, not where it is now and never into itself; a thing anywhere with Move there but where
	 * it lives now. False while the page's workspace kinds load. Whether a destination lies below a moved workspace the
	 * picker answers itself (the dialog's levels never enter it).
	 */
	check(destination: MoveDestination): boolean;
	/** Reads what moving to `to` would take, as the server answers it under the move's own check (once `ready`). */
	read(to: WorkspaceId, context: Context): Promise<MoveRead>;
	/** Moves it to `to` (Move at both ends, checked by the server). */
	move(to: WorkspaceId, context: Context): Promise<void>;
};

/** What a thing's move reads: nothing taken, no options (they are a workspace's). */
const THING_READ: MoveRead = {
	report: {
		things: [],
		unseenThings: 0,
		parties: [],
		unseenParties: 0,
		groupUses: { roles: 0, invites: 0 },
		choices: [],
		archivedLeftOut: false,
	},
	offers: [],
	takesNothing: true,
};

/**
 * A move of `moved` from the page: the same object while `moved`, the page's workspace kinds, the move options and a
 * workspace's parent's hold stay the same (a caller keeps `moved` one object per move, `useMemo`).
 */
export function useMove(moved: Moving): Move {
	const host = useHost<P4Principal>();
	const hold = useHeld(ThingKindsView, {}, WORKSPACE_KINDS);
	const kinds = hold.kind === "ready" ? hold.held.data.workspaceKinds : undefined;
	const options = useRegistry(MoveOptions);
	const parentHold = useHeld(
		Workspace,
		moved.moving === "workspace" ? { workspace: moved.parent } : undefined,
		NO_READ,
	);
	const owner = parentHold.kind === "ready" ? parentHold.held : undefined;
	// A parent that can't be held doesn't keep the move waiting: its read and move then fail with their own words.
	const parentSettled = parentHold.kind !== "loading";
	return useMemo((): Move => {
		const loaded = kinds !== undefined && options !== undefined;
		if (moved.moving === "thing") {
			const { thing, from } = moved;
			return {
				ready: loaded,
				owner: undefined,
				check: (destination) => destination.move && destination.workspace !== from,
				read: async () => THING_READ,
				move: (to, context) => moveThingTo(host, { thing, from, to }, context),
			};
		}
		const { parent, workspace, kind } = moved;
		return {
			ready: loaded && parentSettled,
			owner,
			check: (destination) =>
				kinds !== undefined && destination.workspace !== workspace && mayGo(kinds, moved, destination),
			read: async (to, context) => {
				// Asked once `ready` (the contract): the options are read by then.
				const read = await readMove(host, options!, { parent, workspace, kind, to }, context);
				return { report: read.report, offers: read.offers, takesNothing: takesNothing(read.report) };
			},
			move: (to, context) => moveFrom(host, { parent, workspace, to }, context),
		};
	}, [host, kinds, options, moved, owner, parentSettled]);
}

/** What a move reads of the kinds' data. */
const WORKSPACE_KINDS = ["workspaceKinds"] as const;
