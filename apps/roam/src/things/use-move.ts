// A move from the page (target §8, "Moving a workspace"), asked of the base: where what is moved may go (the move
// dialog's picker's rule), what moving a workspace to one destination would take (`MovePreview`, held per destination
// and live) with the move options' offers there, and the move itself, through the `Workspace` the server checks it in.
// A page asks; it never recomputes the rule.

import {
	type Context,
	type KindName,
	type PiRoamPrincipal,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { type Owned, useAction, useHeld, useHost, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useMemo, useState } from "react";
import { NO_READ } from "../api/v1/web/access.ts";
import type { Moving } from "./contract.web.ts";
import { type MoveOffer, type MoveOption, MoveOptions, offersOf } from "./move-options.ts";
import { mayGo, moveFrom, moveThingTo, takesNothing } from "./move-read.ts";
import { MovePreview, type MoveReport } from "./moves.ts";
import { Workspace } from "./workspace.ts";

/**
 * A destination as a picker's row names it: its id, whether it holds no workspaces (`ChildRow.leaf`), whether the
 * reader has Move there.
 */
export type MoveDestination = { readonly workspace: WorkspaceId; readonly leaf: boolean; readonly move: boolean };

/**
 * What moving to one destination would take, as `useMoveRead` answers it: loading (no destination, the report's first
 * answer, or the options' offers for it not read yet), unavailable (the report denied: no Move at the parent any
 * more; `why`, its words), failed (the report refused as the move would be, or an option's offer failed: `error` in
 * the reader's words), or ready: the report (always nothing for a thing, which takes nothing with it), the move
 * options' offers there, and whether it takes nothing at all (`takesNothing`: the dialog says nothing is lost).
 */
export type MoveRead =
	| { readonly kind: "loading" }
	| { readonly kind: "unavailable"; readonly why: string | undefined }
	| { readonly kind: "failed"; readonly error: string }
	| {
			readonly kind: "ready";
			readonly report: MoveReport;
			readonly offers: readonly MoveOffer[];
			readonly takesNothing: boolean;
	  };

/** A move of one workspace or thing, as `useMove` offers it. */
export type Move = {
	/**
	 * The held object a workspace's move goes through, its parent's `Workspace`, for the caller's action to name
	 * (`useAction(move.owner)`, so the parent stays held while a call is out); none for a thing's move, which goes
	 * through the destination's, known only at the call.
	 */
	readonly owner: Owned | undefined;
	/**
	 * Whether `destination` may take what is moved: a workspace into one holding workspaces, with Move there, not where
	 * it is now and never into itself (`mayGo`); a thing anywhere with Move there but where it lives now. Whether a
	 * destination lies below a moved workspace the picker answers itself (the dialog's levels never enter it).
	 */
	check(destination: MoveDestination): boolean;
	/** Moves it to `to` (Move at both ends, checked by the server). */
	move(to: WorkspaceId, context: Context): Promise<void>;
};

/**
 * A move of `moved` from the page: the same object while `moved` and a workspace's parent's hold stay the same (a
 * caller keeps `moved` one object per move, `useMemo`).
 */
export function useMove(moved: Moving): Move {
	const host = useHost<PiRoamPrincipal>();
	const parentHold = useHeld(
		Workspace,
		moved.moving === "workspace" ? { workspace: moved.parent } : undefined,
		NO_READ,
	);
	// A parent that can't be held keeps no owner: its move then fails with its own words.
	const owner = parentHold.kind === "ready" ? parentHold.held : undefined;
	return useMemo((): Move => {
		if (moved.moving === "thing") {
			const { thing, from } = moved;
			return {
				owner: undefined,
				check: (destination) => destination.move && destination.workspace !== from,
				move: (to, context) => moveThingTo(host, { thing, from, to }, context),
			};
		}
		const { parent, workspace } = moved;
		return {
			owner,
			check: (destination) => mayGo(moved, destination),
			move: (to, context) => moveFrom(host, { parent, workspace, to }, context),
		};
	}, [host, moved, owner]);
}

/**
 * What moving `moved` to `to` would take (see `MoveRead`): for a workspace, its `MovePreview` held for `to` (live: a
 * change that touches the report sends it again; another destination, or the same one chosen again, holds its own) and
 * the move options' offers there, read once per choice of `to` (the latest wins, an older read aborted): ready only
 * with both, so Move is never enabled with offers read for another choice; for a thing, nothing taken once `to` is
 * chosen. One object while what it answers stays (`moved` one object per move, as `useMove`'s).
 */
export function useMoveRead(moved: Moving, to: WorkspaceId | undefined): MoveRead {
	const host = useHost<PiRoamPrincipal>();
	const options = useRegistry(MoveOptions);
	const preview = useHeld(
		MovePreview,
		moved.moving === "workspace" && to !== undefined
			? { parent: moved.parent, workspace: moved.workspace, to }
			: undefined,
		REPORT,
	);
	// One object per choice of `to` (A, B, A: a new one), so an answer shows only for the choice it was read for.
	const request = useMemo(
		(): OffersRequest | undefined =>
			moved.moving === "workspace" && to !== undefined && options !== undefined
				? { to, options, workspace: moved.workspace, kind: moved.kind }
				: undefined,
		[moved, to, options],
	);
	const [offered, setOffered] = useState<Offered | undefined>(undefined);
	// The options read no held object: the component's own calls, the latest choice's read going at once.
	const action = useAction();
	const ask = useEffectEvent(action.overlap);
	useEffect(() => {
		if (request === undefined) return;
		const abort = new AbortController();
		const { options: asked, workspace, kind, to: destination } = request;
		void ask((ctx) =>
			offersOf(asked, { workspace, kind, to: destination, host }, withAbortSignal(abort.signal, ctx)),
		).then((answer) => {
			if (!abort.signal.aborted) setOffered({ request, answer });
		});
		return () => abort.abort();
	}, [request, host]);
	return useMemo((): MoveRead => {
		if (moved.moving === "thing") return to === undefined ? LOADING : THING_READ;
		if (preview.kind !== "ready") return preview.kind === "loading" ? LOADING : preview;
		// Read as soon as the report is in, whatever the offers do (a read member is used where it is read).
		const report = preview.held.data.report;
		if (offered === undefined || offered.request !== request) return LOADING;
		const { answer } = offered;
		if (answer.kind === "failed") return answer;
		return { kind: "ready", report, offers: answer.value, takesNothing: takesNothing(report) };
	}, [moved, to, preview, offered, request]);
}

/** What the move's report hold reads. */
const REPORT = ["report"] as const;

/** The options' offers asked for one choice of a destination. */
type OffersRequest = {
	readonly to: WorkspaceId;
	readonly options: readonly MoveOption[];
	readonly workspace: WorkspaceId;
	readonly kind: KindName;
};

/** The options' offers read, and the choice they were read for. */
type Offered = {
	readonly request: OffersRequest;
	readonly answer:
		| { readonly kind: "done"; readonly value: readonly MoveOffer[] }
		| { readonly kind: "failed"; readonly error: string };
};

const LOADING: MoveRead = { kind: "loading" };

/** What a thing's move reads: nothing taken, no options (they are a workspace's). */
const THING_READ: MoveRead = {
	kind: "ready",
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
