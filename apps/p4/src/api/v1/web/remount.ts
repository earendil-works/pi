// The page's UI drawn anew when a plugin apply ends (page.md, "A plugin apply"): the page's entry and its stand-ins draw
// their content keyed by the applies of the page's host that ended, so each end drops every component, memo, ref and
// render closure made before it, and with them whatever code of a replaced generation they kept. What a component reads
// comes back with its mount: page slots, page state, the address, the held references (given back and taken again in
// the same commit: `held-store.ts`), the scroll positions the chrome keeps per entry. A component's own state, an open
// menu, the focus and a text selection start over.

import { reloadState } from "@earendil-works/chord";
import { useHost } from "@earendil-works/chord/react";
import { createElement, Fragment, type ReactNode, useSyncExternalStore } from "react";

/** Draws `children` keyed by the applies of the page's host that ended: each apply's end mounts them anew. */
export function RemountAtApplies({ children }: { readonly children?: ReactNode }): ReactNode {
	return createElement(Fragment, { key: useAppliesEnded() }, children);
}

/**
 * How many plugin applies of the component's host have ended: it moves at each apply's end, never at its start. Chord's
 * client moves the host's reload revision by one as an apply starts and again as it ends (`ReloadState`), from 0, one
 * apply at a time.
 */
function useAppliesEnded(): number {
	const reloads = reloadState(useHost());
	const { revision, applying } = useSyncExternalStore(reloads.subscribe, reloads.read, reloads.read);
	return (applying ? revision - 1 : revision) / 2;
}
