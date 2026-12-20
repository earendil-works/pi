// Whether the page's viewport is a phone's (below 48rem): the one rule the page's phone and desktop forms take. The
// viewport needs no measuring: its media query answers at once, so the form is known before a component's first
// render, and nothing is drawn by a guess (target §18).

import { useSyncExternalStore } from "react";

/** Whether the viewport is narrower than 48rem now, following it as it crosses. */
export function useNarrowViewport(): boolean {
	return useSyncExternalStore(subscribe, isNarrow);
}

/** Below 48rem of the viewport. */
const NARROW = "(width < 48rem)";

/** Whether the viewport is narrow now. */
function isNarrow(): boolean {
	return narrowQuery().matches;
}

/** Subscribes `changed` to the viewport crossing 48rem. */
function subscribe(changed: () => void): () => void {
	const list = narrowQuery();
	// A host can post its new layout between resizing a frame and the browser delivering media changes.
	// A query read in that interval can already match the new size without delivering a change event.
	list.addEventListener("change", changed);
	window.addEventListener("resize", changed);
	return () => {
		list.removeEventListener("change", changed);
		window.removeEventListener("resize", changed);
	};
}

/**
 * The page's one query for 48rem, made on first use (never at import: `/v1/web` is imported in Node too), so a render
 * reads it without making another and every subscriber listens on the same one.
 */
let query: MediaQueryList | undefined;

/** The page's query, made at its first use. */
function narrowQuery(): MediaQueryList {
	query ??= matchMedia(NARROW);
	return query;
}
