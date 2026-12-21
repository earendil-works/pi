// Modal routes (target §21, "Modal routes"): a registered page part drawn over the main area, named by the address's
// `?modal=<id>[/<segment>…]`, one at a time. Page data only: the server never reads them (a page reads `ModalRoutes`
// with `useRegistry`).

import type { FacetHost, FacetSelf, ModalRouteId, PiRoamPrincipal, TableItem } from "@earendil-works/pi-roam/v1";
import type { RouteShape, ViewRoute } from "@earendil-works/pi-roam/v1/web";
import type { ComponentType } from "react";
import type { AnyRouteShape, ErasedRoute } from "../api/v1/web/route.ts";
import { collect, collectedByKey } from "./collect.ts";
import { thingsPlugin } from "./plugin.ts";

/**
 * What a modal route gets from its host: its own piece of the address (after its id), as views get theirs, and its
 * close (the host's: back to the page under it, `closeModalRoute`), which every way out calls (its close button,
 * Escape, a press beside it, a swipe). A modal route is one history entry, so its route's `go` and `replace` both
 * change its piece in place (Back closes it from any piece); a step of its own would be a page's (a link out of it).
 */
export type ModalRouteProps<R = undefined> = {
	readonly route: ViewRoute<R>;
	readonly close: () => void;
};

/**
 * A modal route as a plugin registers it: its id (a view id's characters, the plugin's name first: `<plugin>Plugin
 * .modalRoute(short)`), its component, which draws its own frame over the page (a modal, a sheet), and its piece's
 * shape (none: no segments of its own, and a component given no piece's value).
 */
export type ModalRouteView<R = undefined> = (
	| { readonly component: ComponentType<ModalRouteProps<undefined>>; readonly route?: undefined }
	| { readonly component: ComponentType<ModalRouteProps<R>>; readonly route: RouteShape<R> }
) & { readonly id: ModalRouteId };

/**
 * What the page hands a registered modal route: `ModalRouteProps` with its route erased (`ErasedRoute`), as its shape
 * is.
 */
export type RegisteredModalRouteProps = Omit<ModalRouteProps, "route"> & { readonly route: ErasedRoute };

/** A modal route as the page keeps it: its piece's type erased. */
export type RegisteredModalRoute = {
	readonly id: ModalRouteId;
	readonly component: ComponentType<RegisteredModalRouteProps>;
	readonly route: AnyRouteShape | undefined;
};

/** Every modal route, by id in plugin order (the first by plugin name wins an id; a second is reported). */
export const ModalRoutes = thingsPlugin.registry<
	readonly RegisteredModalRoute[],
	ReadonlyMap<string, TableItem<RegisteredModalRoute>>
>("modal-routes", { version: 1 });

/** Registers a modal route. */
export function modalRouteView<R = undefined>(self: FacetSelf, modalRoute: ModalRouteView<R>): void {
	collect(self, ModalRoutes, [
		{
			id: modalRoute.id,
			// The host parses the piece with this entry's own shape, so the modal route only ever gets values of `R`, and sends
			// what the same shape formats: its route is the erased one's `ViewRoute<R>`.
			component: modalRoute.component as ComponentType<
				ModalRouteProps<R>
			> as ComponentType<RegisteredModalRouteProps>,
			route: modalRoute.route,
		},
	]);
}

/** Serves `ModalRoutes` on the page (the things layer's web facet). */
export function serveModalRoutes(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(ModalRoutes, { compose: (table, { report }) => collectedByKey(table, (entry) => entry.id, report) });
}
