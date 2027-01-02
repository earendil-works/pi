// The scroll positions of the list's two edges (`plain-list.tsx`). Where the browser has no scroll anchoring (Safari
// before 27) the scroller stands on its end (`data-reversed`: `flex-direction: column-reverse`), so rows coming or
// changing above the reader move nothing on screen with no write; its scroll position is then 0 at the end and
// negative above it. Elsewhere 0 is the top.

/** Whether `element` stands on its end (`data-reversed`). */
export function reversed(element: HTMLElement): boolean {
	return element.dataset.reversed !== undefined;
}

/** The scroll position at the end. */
export function endTop(element: HTMLElement): number {
	return reversed(element) ? 0 : element.scrollHeight - element.clientHeight;
}

/** The scroll position at the top. */
export function startTop(element: HTMLElement): number {
	return reversed(element) ? element.clientHeight - element.scrollHeight : 0;
}

/** How far `element`'s scroll position is from its end. */
export function fromEnd(element: HTMLElement): number {
	return endTop(element) - element.scrollTop;
}
