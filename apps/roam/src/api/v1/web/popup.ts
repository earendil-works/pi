// A menu's or a popover's open state for the page (target §18, `usePopup`): Base UI's menus close on an item's click, a
// click outside or Escape, never when the page traverses, so a menu open at the browser's Back or Forward would follow
// it onto the page it lands on. While open it is one of the page's open overlays (target §21, "Commands and keys"),
// beside the sheets' frames: the newest open one is the topmost overlay, where a key press starts when the focus is not
// inside it, so the view under an open popup gets no commands. The answer carries its link to that overlay
// (`POPUP_LINK`): a popup wrapper's root (`Menu`, `ContextMenu`, `Popover`, `overlay-wrappers.ts`) draws it, its popup
// is the overlay's modal scope, and from then on the overlay is open only while the popup is open and a root of it is
// mounted, so a root that stops rendering while open leaves no overlay behind. A popup no wrapper draws (Elanor's own
// menu) is an overlay while open. Browser only.

import { useCallback, useLayoutEffect, useMemo, useState } from "react";
import { type Overlay, openOverlay, scopesOf } from "./scope-walk.ts";

/** The key of a popup's link to its overlay on its answer. */
export const POPUP_LINK: unique symbol = Symbol("pi.popup-link");

/**
 * A menu's root props (Elanor's `Menu.Root`, `ContextMenu.Root`, the switcher's): its open state, and its link to its
 * overlay (the base's: a popup wrapper's root reads it).
 */
export type Popup = {
	readonly open: boolean;
	/** Pass the root's event details along: Base UI may deliver the press a frame later, after Back. */
	readonly onOpenChange: (open: boolean, details?: { readonly event: Event }) => void;
	readonly [POPUP_LINK]?: PopupLink;
};

/**
 * A popup's link to its overlay: its open state, how many popup wrapper roots draw it now, whether one ever did, and
 * the overlay's removal while it is open.
 */
export type PopupLink = {
	readonly overlay: Overlay;
	open: boolean;
	roots: number;
	wrapped: boolean;
	close: (() => void) | undefined;
};

/** A menu's open state, spread on its root: the menu closes when the page traverses (Back, Forward). */
export function usePopup(): Popup {
	const scopes = scopesOf(window);
	const [entry, setEntry] = useState<number>();
	const open = entry === scopes.traversed;
	const [link] = useState(newLink);
	const onOpenChange = useCallback<Popup["onOpenChange"]>(
		(next, details) => {
			if (next && details && details.event.timeStamp < scopes.traversed) return;
			setEntry(next ? scopes.traversed : undefined);
		},
		[scopes],
	);
	// With the commit that draws it, not in an effect after it: a Back in between would leave the popup open.
	useLayoutEffect(() => {
		if (!open) return;
		// Every traversal fires `popstate` (WebKit's Back in a cross-origin frame fires nothing else).
		const popped = () => setEntry(undefined);
		if (entry !== scopes.traversed) return popped(); // Traversed between render and commit.
		window.addEventListener("popstate", popped);
		return () => window.removeEventListener("popstate", popped);
	}, [open, entry, scopes]);
	useLayoutEffect(() => {
		link.open = open;
		synced(link);
		return () => {
			link.open = false;
			synced(link);
		};
	}, [open, link]);
	return useMemo(() => ({ open, onOpenChange, [POPUP_LINK]: link }), [open, onOpenChange, link]);
}

/** A closed popup's link. */
function newLink(): PopupLink {
	return { overlay: { scope: undefined }, open: false, roots: 0, wrapped: false, close: undefined };
}

/**
 * For a popup wrapper's root: it draws `popup` while mounted, so the popup's overlay is open only while the popup is
 * open and a root draws it. Answers its end.
 */
export function drawnBy(link: PopupLink): () => void {
	link.wrapped = true;
	link.roots += 1;
	synced(link);
	return () => {
		link.roots -= 1;
		synced(link);
	};
}

/** Opens or closes `link`'s overlay as its state asks: open while the popup is, and drawn where a wrapper draws it. */
function synced(link: PopupLink): void {
	const wanted = link.open && (!link.wrapped || link.roots > 0);
	if (wanted && link.close === undefined) link.close = openOverlay(scopesOf(window), link.overlay);
	else if (!wanted && link.close !== undefined) {
		link.close();
		link.close = undefined;
	}
}
