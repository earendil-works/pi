// Whether the page's viewport is a phone's (below 48rem): the chrome takes its phone form by the viewport, since the
// bar spans the page (an inline component takes it by its own container instead).

import { useSyncExternalStore } from "react";

/** Below 48rem of the viewport. */
const NARROW = "(width < 48rem)";

/** Whether the viewport is narrower than 48rem now, following it. */
export function useNarrowViewport(): boolean {
	return useSyncExternalStore(subscribe, isNarrow);
}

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
