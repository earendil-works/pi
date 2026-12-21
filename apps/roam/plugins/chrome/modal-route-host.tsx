// The page's modal route (target §21, "Modal routes"), drawn by the chrome's frame over whatever it shows, from the
// page's start: the modal route the address names at its piece, in a boundary of its own whose failure stays
// dismissible, or a dismissible "Not available" for an id no plugin registers; nothing while the modal routes load. The
// boundary holds all of the modal route's code, the parse of its piece too, so a plugin's modal route failing fails
// only the modal route; another piece (a section) tries again, and a piece changed while it is well renders it on,
// nothing mounted anew. It renders apart from the page under it, so a modal route opened, changed or closed renders
// nothing of that page. When it closes and the focus was left on nothing (the control that opened it gone, as a menu's
// item is), the main area takes it, as at an arrival.

import { thingsMessages } from "@earendil-works/pi-roam/v1";
import { SheetFrame, useHostedRoute, useMessages, useMessageText } from "@earendil-works/pi-roam/v1/web";
import { closeModalRoute, type ModalRouteShown, useModalRouteView } from "@earendil-works/pi-roam/v1/web/kit";
import { memo, type ReactNode, type RefObject, useLayoutEffect, useRef } from "react";
import { focusMain } from "./entry-scroll.ts";
import { messages } from "./messages.ts";
import { ViewBoundary } from "./view-boundary.tsx";

/** The modal route the address names over the page (see the file's head); `main` the frame's main area. */
export const ModalRouteHost = memo(function ModalRouteHost({ main }: { readonly main: RefObject<HTMLElement | null> }) {
	const shown = useModalRouteView();
	const open = shown.kind !== "none";
	// Whether a modal route shows now: a cleanup of a mount React replays (StrictMode's) closes nothing.
	const shows = useRef(open);
	useLayoutEffect(() => {
		shows.current = open;
		if (!open) return;
		return () => {
			// Queued after the modal route's own return of the focus (Base UI's, queued as its subtree left, before this
			// cleanup), so a surviving opener gets it first.
			queueMicrotask(() => {
				if (!shows.current && main.current !== null) focusMain(main.current);
			});
		};
	}, [open, main]);
	switch (shown.kind) {
		case "none":
			return null;
		case "unavailable":
			return <Unavailable />;
		case "modal-route":
			return <Hosted shown={shown} />;
	}
});

/** What `Hosted` draws: the registered modal route the address names, at its piece. */
type ShownModalRoute = Extract<ModalRouteShown, { readonly kind: "modal-route" }>;

/** The registered modal route the address names, at its piece, in its boundary (see the file's head). */
function Hosted({ shown }: { readonly shown: ShownModalRoute }) {
	const { t } = useMessages(messages);
	return (
		<ViewBoundary
			code={[shown.modalRoute, shown.piece]}
			details={t("details")}
			frame={Failed}
			title={t("stopped")}
			what="a modal route"
		>
			<ModalRoute shown={shown} />
		</ViewBoundary>
	);
}

/** The modal route's own code: its piece parsed by its shape, and its component given the route over it. */
function ModalRoute({ shown }: { readonly shown: ShownModalRoute }) {
	const { modalRoute, piece, onPiece } = shown;
	const route = useHostedRoute(modalRoute.route, piece, onPiece);
	const { component: View } = modalRoute;
	return <View close={closeModalRoute} route={route} />;
}

/** A modal route's failure, in a frame its close button, Escape and Back close. */
function Failed({ children }: { readonly children: ReactNode }) {
	const { t } = useMessages(messages);
	return (
		<SheetFrame onClose={closeModalRoute} title={t("stopped")}>
			{children}
		</SheetFrame>
	);
}

/** A modal route no plugin registers (a link from before a plugin went): "Not available", closed as any. */
function Unavailable() {
	const text = useMessageText();
	return (
		<SheetFrame onClose={closeModalRoute} title={text(thingsMessages.message("notAvailable"))}>
			<span data-modal-route-unavailable="" />
		</SheetFrame>
	);
}
