// `useMoveDrop` (target §8, "Moving a workspace"; D751): the one rule for a workspace dropped on another, shared by
// every app that drags workspaces (Super Admin, the coding rail). It reads the move's report and the kinds' options;
// when the move takes nothing and no option is on by default, it moves at once and shows `MovedNotice` with its Undo
// (a move back to where it was); otherwise it opens `MoveDialog` on that destination. The app renders `view` where it
// shows such things, and `error` (a refused read or move) as it shows errors. Hook only: the base bundle carries this
// file through `/v1/web`, the components are the tokens'.

import type { Context, P4Principal } from "@earendil-works/p4/v1";
import { useHost, useMessages, useRegistry } from "@earendil-works/p4/v1/web";
import { createElement, type ReactNode, useState } from "react";
import { MoveDialog, MovedNotice, useAction } from "./contract.web.ts";
import { MoveOptions } from "./move-options.ts";
import { linkIn, type MoveTarget, readMove, takesNothing } from "./move-read.ts";
import { page } from "./page-messages.ts";
import { Workspace } from "./workspace.ts";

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
	const { t } = useMessages(page);
	const host = useHost<P4Principal>();
	const options = useRegistry(MoveOptions) ?? NO_OPTIONS;
	const action = useAction();
	const [shown, setShown] = useState<Shown | undefined>(undefined);
	/** Moves `workspace` from right below `from` to right below `to` through `from`'s `Workspace`, held for the call. */
	const move = async (from: string, workspace: string, to: string, ctx: Context) => {
		const ref = await host.get(Workspace, { workspace: from }, ctx);
		try {
			await linkIn(ref).moveWorkspace({ workspace, to }, ctx);
		} finally {
			ref.release();
		}
	};
	const drop = (args: MoveDropArgs) =>
		action.run(async (ctx) => {
			const read = await readMove(host, options, args, ctx);
			if (!takesNothing(read.report) || read.offers.some((offer) => offer.byDefault)) {
				setShown({ kind: "dialog", move: args });
				return;
			}
			await move(args.parent, args.workspace, args.to, ctx);
			setShown({ kind: "notice", move: args });
		});
	const close = () => setShown(undefined);
	const view =
		shown === undefined
			? null
			: shown.kind === "dialog"
				? createElement(MoveDialog, {
						kind: shown.move.kind,
						onClose: close,
						parent: shown.move.parent,
						to: shown.move.to,
						workspace: shown.move.workspace,
					})
				: createElement(MovedNotice, {
						onDone: close,
						// Back where it was: from its new parent to its old one, under the same checks.
						onUndo: () => action.run((ctx) => move(shown.move.to, shown.move.workspace, shown.move.parent, ctx)),
						text: t("movedTo", shown.move.name, shown.move.toName),
					});
	return { drop, view, error: action.error };
}

const NO_OPTIONS: readonly never[] = [];
