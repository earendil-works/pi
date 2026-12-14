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
		const traversed = (event: NavigationCurrentEntryChangeEvent) => {
			if (event.navigationType === "traverse") setOpen(false);
		};
		// Every traversal fires `popstate`; WebKit's Back in a cross-origin frame fires nothing else.
		const popped = () => setOpen(false);
		navigation.addEventListener("currententrychange", traversed);
		window.addEventListener("popstate", popped);
		return () => {
			navigation.removeEventListener("currententrychange", traversed);
			window.removeEventListener("popstate", popped);
		};
	}, [open]);
	return useMemo(() => ({ open, onOpenChange: setOpen }), [open]);
}
