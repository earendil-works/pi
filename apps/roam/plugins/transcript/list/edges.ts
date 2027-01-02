// The scroll positions of the list's two edges (`plain-list.tsx`). Where the list doesn't count on scroll anchoring
// (Safari) the scroller stands on its end (`data-reversed`: `flex-direction: column-reverse`), so rows coming or
// changing above the reader move nothing on screen with no write; its scroll position is then 0 at the end and
// negative above it, or past 0 as far as content hangs there (`held`). Elsewhere 0 is the top.

/** Whether `element` stands on its end (`data-reversed`). */
export function reversed(element: HTMLElement): boolean {
	return element.dataset.reversed !== undefined;
}

/**
 * How much of the content hangs past the end `element` stands on, in pixels (`data-held`, the opposite margin at the
 * content's end): what came below a reader away from it. They scroll on into it, to positions past 0. Less than 0: it got
 * shorter there, and as much room stands below it.
 */
export function held(element: HTMLElement): number {
	return Number(element.dataset.held ?? 0);
}

/** The scroll position at the end. */
export function endTop(element: HTMLElement): number {
	return reversed(element) ? held(element) : element.scrollHeight - element.clientHeight;
}

/** The scroll position at the top. */
export function startTop(element: HTMLElement): number {
	if (!reversed(element)) return 0;
	// By the content itself: the scroll height counts what hangs past the end in WebKit alone.
	const content = (element.firstElementChild as HTMLElement).offsetHeight;
	const top = element.clientHeight - content + held(element);
	// Past 0 where more hangs past the end than the rows drawn above it leave room for.
	return held(element) > 0 ? top : Math.min(0, top);
}

/** How far `element`'s scroll position is from its end. */
export function fromEnd(element: HTMLElement): number {
	return endTop(element) - element.scrollTop;
}
