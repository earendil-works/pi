// Where a link or a move to a target goes (target §18, §21): a `Destination` and its arrival address (`arrivalAt`).
// Pure, in the base's page code (`/v1/web`).

import type { ViewId } from "@earendil-works/pi-roam/v1";
import type { Face, RouteOf, Target } from "../api/v1/web/route.ts";

/**
 * Where a link or a move to a target goes (see the file's head): the drawing app's piece, its Settings face, an app or
 * a view with its piece, or the target's defaults; left out, a workspace's own app, else the drawing app.
 */
export type Destination =
	| { readonly kind: "piece"; readonly piece: readonly string[] }
	| { readonly kind: "settings" }
	| { readonly kind: "app"; readonly app: ViewId; readonly piece?: readonly string[] }
	| { readonly kind: "view"; readonly view: ViewId; readonly piece?: readonly string[] }
	| { readonly kind: "default" };

/** The arrival address's route of `target` going to `to` from a page the app `drawing` draws (none: no app). */
export function arrivalAt(target: Target, to: Destination | undefined, drawing: ViewId | undefined): RouteOf<"at"> {
	const at = (face: Face, piece: readonly string[], from?: ViewId): RouteOf<"at"> => ({
		kind: "at",
		target,
		face,
		from,
		piece,
	});
	if (to === undefined) return at(NONE, NO_PIECE, drawing);
	switch (to.kind) {
		case "piece":
			return drawing === undefined ? at(NONE, NO_PIECE) : at({ kind: "app", app: drawing }, to.piece);
		case "settings":
			return target.kind === "workspace" || target.kind === "thing"
				? at(SETTINGS, NO_PIECE, drawing)
				: at(NONE, NO_PIECE);
		case "app":
			return at({ kind: "app", app: to.app }, to.piece ?? NO_PIECE);
		case "view":
			return at({ kind: "view", view: to.view }, to.piece ?? NO_PIECE);
		case "default":
			return at(NONE, NO_PIECE);
	}
}

const NONE = { kind: "none" } as const;

const SETTINGS = { kind: "settings" } as const;

const NO_PIECE: readonly string[] = [];
