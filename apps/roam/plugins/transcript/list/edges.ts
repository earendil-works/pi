// The scroll positions of the list's two edges (`plain-list.tsx`). Where the list doesn't count on scroll anchoring
// (Safari) the scroller stands on the end of its column (`data-reversed`: `flex-direction: column-reverse`), so rows
// coming or changing above the reader move nothing on screen with no write. Its scroll position is 0 there, negative
// above, and past 0 in what came after the list opened, which hangs past the column: WebKit scrolls on into it. Elsewhere 0 is the top.

/** Whether `element` stands on its column's end (`data-reversed`). */
export function reversed(element: HTMLElement): boolean {
	return element.dataset.reversed !== undefined;
}

/** The scroll position at the top. */
export function startTop(element: HTMLElement): number {
	return reversed(element)
		? Math.min(0, element.clientHeight - (element.firstElementChild as HTMLElement).offsetHeight)
		: 0;
}

/** The scroll position at the end. */
export function endTop(element: HTMLElement): number {
	return element.scrollHeight - element.clientHeight + startTop(element);
}

/** How far `element`'s scroll position is from its end. */
export function fromEnd(element: HTMLElement): number {
	return endTop(element) - element.scrollTop;
}
