// A menu's open state for the page (target §18, `usePopup`): Base UI's menus close on an item's click, a click outside
// or Escape, never when the page traverses, so a menu open at the browser's Back or Forward would follow it onto the
// page it lands on. Browser only.

import { useEffect, useMemo, useState } from "react";

/** A menu's root props (Elanor's `Menu.Root`, `ContextMenu.Root`, the switcher's): its open state. */
export type Popup = { readonly open: boolean; readonly onOpenChange: (open: boolean) => void };

/** A menu's open state, spread on its root: the menu closes when the page traverses (Back, Forward). */
export function usePopup(): Popup {
	const [open, setOpen] = useState(false);
	useEffect(() => {
		if (!open) return;
		const close = (event: NavigationCurrentEntryChangeEvent) => {
			if (event.navigationType === "traverse") setOpen(false);
		};
		navigation.addEventListener("currententrychange", close);
		return () => navigation.removeEventListener("currententrychange", close);
	}, [open]);
	// One object per open state: a menu's root (or a memo) keyed on it sees a change only when it opened or closed.
	return useMemo(() => ({ open, onOpenChange: setOpen }), [open]);
}
