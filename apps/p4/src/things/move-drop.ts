// `useMoveDrop` (target §8, "Moving a workspace"): the one rule for a workspace dropped on another, shared through
// `/v1/web` by every app that drags workspaces (later the coding rail). It reads the move's report and the
// kinds' options; when the move takes nothing and no option is on by default, it moves at once and shows `MovedNotice`
// with its Undo (a move back to where it was); otherwise it opens `MoveDialog` on that destination. The app renders
// `view` where it shows such things, and `error` (a refused read or move) as it shows errors. Hook only, in the base's
// page code (`/v1/web`); the components are the tokens'.

import type { Host, P4Principal } from "@earendil-works/p4/v1";
import { useHost, useRegistry } from "@earendil-works/p4/v1/web";
import { createElement, type ReactNode, useCallback, useMemo, useState } from "react";
import { type Action, MoveDialog, MovedNotice, useAction } from "./contract.web.ts";
import { MoveOptions } from "./move-options.ts";
import { type MoveTarget, moveFrom, readMove, takesNothing } from "./move-read.ts";

/** A drop: the move, and the names its notice says (the dragged row's and the destination's, as the app shows them). */
export type MoveDropArgs = MoveTarget & { readonly name: string; readonly toName: string };

/** A drop helper: `drop`, what to render for it now (the dialog, the notice, or nothing), and its last refusal. */
export type MoveDrop = {
	drop(args: MoveDropArgs): void;
	readonly view: ReactNode;
	readonly error: string | undefined;
};

/** What a drop shows after it: the dialog on its destination, or the notice of a move made at once. */
type Shown = { readonly kind: "dialog" | "notice"; readonly move: MoveDropArgs };

/** The drop rule (see the file's head). */
export function useMoveDrop(): MoveDrop {
	const host = useHost<P4Principal>();
	const options = useRegistry(MoveOptions) ?? NO_OPTIONS;
	const action = useAction();
	const [shown, setShown] = useState<Shown | undefined>(undefined);
	const { run, error } = action;
	// `drop` and `view` change only with what they read: a row or a memo keyed on them holds while nothing changed.
	const drop = useCallback(
		(args: MoveDropArgs) =>
			run(async (ctx) => {
				const read = await readMove(host, options, args, ctx);
				if (!takesNothing(read.report) || read.offers.some((offer) => offer.byDefault)) {
					setShown({ kind: "dialog", move: args });
					return;
				}
				await moveFrom(host, args, ctx);
				setShown({ kind: "notice", move: args });
			}),
		[run, host, options],
	);
	const view = useMemo(() => shownView(shown, host, run, () => setShown(undefined)), [shown, host, run]);
	return useMemo(() => ({ drop, view, error }), [drop, view, error]);
}

/** What a drop shows after it (`shown`): the dialog, the notice with its Undo (`run`), or nothing. */
function shownView(
	shown: Shown | undefined,
	host: Host<P4Principal>,
	run: Action["run"],
	close: () => void,
): ReactNode {
	return shown === undefined
		? null
		: shown.kind === "dialog"
			? createElement(MoveDialog, {
					moving: "workspace",
					kind: shown.move.kind,
					onClose: close,
					parent: shown.move.parent,
					to: shown.move.to,
					workspace: shown.move.workspace,
				})
			: createElement(MovedNotice, {
					onDone: close,
					// Back where it was: from its new parent to its old one, under the same checks.
					onUndo: () =>
						run((ctx) =>
							moveFrom(
								host,
								{ parent: shown.move.to, workspace: shown.move.workspace, to: shown.move.parent },
								ctx,
							),
						),
					name: shown.move.name,
					toName: shown.move.toName,
				});
}

const NO_OPTIONS: readonly never[] = [];
