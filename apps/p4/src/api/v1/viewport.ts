// Whether the page's viewport is a phone's (below 48rem): the one rule every part of the page takes its phone or desktop
// form by (the chrome, the sheets' frame, the things layer's components, the pane grid). The viewport needs no
// measuring: `matchMedia` answers at once, so the form is known before a component's first render, and nothing is
// drawn by a guess (target §18).

import { useSyncExternalStore } from "react";

/** Whether the viewport is narrower than 48rem now, following it as it crosses. */
export function useNarrowViewport(): boolean {
	return useSyncExternalStore(subscribe, isNarrow);
}

/** Below 48rem of the viewport. */
const NARROW = "(width < 48rem)";

/** Whether the viewport is narrow now. */
function isNarrow(): boolean {
	return matchMedia(NARROW).matches;
}

/** Subscribes `changed` to the viewport crossing 48rem. */
function subscribe(changed: () => void): () => void {
	const query = matchMedia(NARROW);
	query.addEventListener("change", changed);
	return () => query.removeEventListener("change", changed);
}
