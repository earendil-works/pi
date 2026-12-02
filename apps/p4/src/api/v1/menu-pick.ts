// A menu whose items move the history (`/v1/web`): a pick closes the menu first and runs its navigation once the
// closed menu has been painted, since a browser's back transition (Chrome on Android) shows an entry as it was last
// painted, and the entry left must not hold the open menu. One hook per menu: its root takes `root` (Elanor's
// `Menu.Root`, `ContextMenu.Root` or the project switcher's), its items call `pick`.

import { useRef, useState } from "react";
import { afterPaint } from "./after-paint.ts";

/** A menu's open state, and its picks that run once it closed. */
export type MenuPick = {
	/** The props of the menu's root: its open state, followed and set by the menu. */
	readonly root: {
		readonly open: boolean;
		readonly onOpenChange: (open: boolean) => void;
		readonly onOpenChangeComplete: (open: boolean) => void;
	};
	/** Closes the menu and runs `then` (a navigation) once the closed menu has been painted. */
	pick(then: () => void): void;
};

/** A menu whose picks navigate only from a painted page without it (see the file's head). */
export function useMenuPick(): MenuPick {
	const [open, setOpen] = useState(false);
	const picked = useRef<(() => void) | undefined>(undefined);
	return {
		root: {
			open,
			onOpenChange: setOpen,
			// Called once the menu's closing (its animation) is over: the pick runs after that frame is painted.
			onOpenChangeComplete: (now) => {
				const then = picked.current;
				if (now || then === undefined) return;
				picked.current = undefined;
				afterPaint(window, then);
			},
		},
		pick: (then) => {
			picked.current = then;
			setOpen(false);
		},
	};
}
