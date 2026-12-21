// What the page draws over its main area (target §21, "Modal routes"): the modal route the address names, decided once
// by the chrome's frame (`useModalRouteView`), apart from the page under it. It reads only the modal route's part of
// the address, so the page under it renders nothing when a modal route opens, changes or closes. A modal route is one
// history entry: every change of its piece is made in place, over the page's part as the entry has it then, and only
// while that entry still names the same modal route (`replaceModalRoute`).

import type { ModalRouteId } from "@earendil-works/pi-roam/v1";
import { type OnPiece, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import { replaceModalRoute, useModalRouteAddress } from "../api/v1/web/route.ts";
import { ModalRoutes, type RegisteredModalRoute } from "./modal-routes.ts";

/**
 * What the page draws over its main area: nothing (no modal route named, or the modal routes still loading), "Not
 * available" (an id no plugin registers, or a value naming none), or the registered modal route at its piece, with how
 * its piece's changes become the page's history (`onPiece`: in place, a push as a replace; one function while the modal
 * route stays).
 */
export type ModalRouteShown =
	| { readonly kind: "none" }
	| { readonly kind: "unavailable" }
	| {
			readonly kind: "modal-route";
			readonly modalRoute: RegisteredModalRoute;
			readonly piece: readonly string[];
			readonly onPiece: OnPiece;
	  };

/** What the page draws over its main area for its address (see the file's head): one object while that stays. */
export function useModalRouteView(): ModalRouteShown {
	const route = useModalRouteAddress();
	const modalRoutes = useRegistry(ModalRoutes);
	const id = route.kind === "modal-route" ? route.modalRoute : undefined;
	// One function per modal route: a change of its piece hands its route the same host callback.
	const onPiece = useMemo(() => (id === undefined ? undefined : inPlace(id)), [id]);
	return useMemo((): ModalRouteShown => {
		if (route.kind === "none" || modalRoutes === undefined) return NONE;
		const modalRoute = route.kind === "modal-route" ? modalRoutes.get(route.modalRoute)?.value : undefined;
		if (modalRoute === undefined || route.kind !== "modal-route" || onPiece === undefined) return UNAVAILABLE;
		return { kind: "modal-route", modalRoute, piece: route.piece, onPiece };
	}, [route, modalRoutes, onPiece]);
}

const NONE = { kind: "none" } as const;

const UNAVAILABLE = { kind: "unavailable" } as const;

/** How modal route `modalRoute`'s piece changes become the page's history: in place, whether asked as a step or not. */
function inPlace(modalRoute: ModalRouteId): OnPiece {
	return (piece) => replaceModalRoute(modalRoute, piece);
}
