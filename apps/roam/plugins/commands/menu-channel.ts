// How what opens the command menu from outside its page hold reaches it (target §21, "Commands and keys"): the base
// hands a handler's `{ page }` answer and a command's failure to the plugin's `CommandMenu` contribution, a control
// opens it on a titled page through `CommandMenuOpener`, and the button is drawn where an app places it
// (`CommandMenuButton`), all far from the hold that draws the menu. The web
// facet makes one channel for them and the hold, living as long as the facet (no module state); the hold listens while
// mounted.

import type { ReactNode } from "react";

/**
 * What the menu's hold is asked: to open on its root page (a button, with the element focused before its press;
 * `null`: nothing), or on a page a handler answered (untitled: the base hands no title) or a control opened (titled:
 * its chip); or to show that a command failed (its id, the error).
 */
export type MenuAsk =
	| { readonly kind: "root"; readonly focused: Element | null }
	| { readonly kind: "page"; readonly page: ReactNode; readonly title: string | undefined }
	| { readonly kind: "failed"; readonly command: string; readonly error: unknown };

/** The facet's one way to the menu's hold. */
export type MenuChannel = {
	/** Asks the menu to open (or, open, to show the page); nothing while no hold listens. */
	readonly ask: (asked: MenuAsk) => void;
	/** Makes `ask` call `listener`; the answer stops it. */
	readonly listen: (listener: (asked: MenuAsk) => void) => () => void;
};

/** A channel with no listener yet. */
export function menuChannel(): MenuChannel {
	let listening: ((asked: MenuAsk) => void) | undefined;
	return {
		ask: (asked) => listening?.(asked),
		listen: (listener) => {
			listening = listener;
			return () => {
				if (listening === listener) listening = undefined;
			};
		},
	};
}
