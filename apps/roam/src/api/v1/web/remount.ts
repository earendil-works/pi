// The page's UI drawn anew when a client reload of plugin scripts ends (page.md, "A plugin apply"): the page's entry
// (and a component test's page) draws its content keyed by the reloads of the page's host that ended, so each end drops every
// component, memo, ref and render closure made before it, and with them whatever code of a replaced generation they
// kept. What a component reads comes back with its mount: page slots, page state, the address, a held reference that
// was ready (given back and taken again in the same commit: `held-store.ts`), the scroll positions the chrome keeps per
// entry. A component's own state, an open menu, the focus and a text selection start over.

import { reloadState } from "@earendil-works/chord";
import { useHost } from "@earendil-works/chord/react";
import { createElement, Fragment, type ReactNode, useSyncExternalStore } from "react";

/** Draws `children` keyed by the plugin script reloads of the page's host that ended: each end mounts them anew. */
export function RemountAtApplies({ children }: { readonly children?: ReactNode }): ReactNode {
	return createElement(Fragment, { key: useAppliesEnded() }, children);
}

/**
 * How many reloads of plugin scripts the component's host's client has ended: it moves at each one's end, never at its
 * start. Chord's client moves the host's reload revision by one as it starts applying a changed script set and again as
 * that ends (`ReloadState`), from 0, one at a time.
 */
function useAppliesEnded(): number {
	const reloads = reloadState(useHost());
	const { revision, applying } = useSyncExternalStore(reloads.subscribe, reloads.read, reloads.read);
	return (applying ? revision - 1 : revision) / 2;
}
