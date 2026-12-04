// Whether the page is worked by touch (a coarse pointer): there focusing the composer's text raises the on-screen
// keyboard, and Enter adds a line. One query for the composer and its pickers, so they agree on what is touch.

import { useSyncExternalStore } from "react";

/** A touch screen: no hardware keyboard, and focusing the field raises the on-screen one. */
const TOUCH = "(pointer: coarse)";

/** Whether the pointer is coarse; it can change while mounted (a tablet's keyboard attached). */
export function useTouch(): boolean {
	return useSyncExternalStore(subscribe, matches);
}

/** Calls `changed` when `TOUCH` starts or stops matching; one function, so React subscribes once. */
function subscribe(changed: () => void): () => void {
	const query = matchMedia(TOUCH);
	query.addEventListener("change", changed);
	return () => query.removeEventListener("change", changed);
}

function matches(): boolean {
	return matchMedia(TOUCH).matches;
}
