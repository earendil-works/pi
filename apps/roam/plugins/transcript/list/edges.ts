// The scroll positions of the list's two edges (`plain-list.tsx`). Where the list doesn't count on scroll anchoring
// (Safari) the scroller stands on its end (`data-reversed`: `flex-direction: column-reverse`), so rows coming or
// changing above the reader move nothing on screen with no write; its scroll position is then 0 at the end and
// negative above it. The column keeps its height as the run grows below a reader (`data-capped`):
// its scrollable overflow is the distance from that old end to the new one. Elsewhere 0 is the top.

/** Whether `element` stands on its end (`data-reversed`). */
export function reversed(element: HTMLElement): boolean {
	return element.dataset.reversed !== undefined;
}

/** The scroll position at the end. */
export function endTop(element: HTMLElement): number {
	if (!reversed(element)) return element.scrollHeight - element.clientHeight;
	if (element.dataset.capped === undefined) return 0;
	const box = element.firstElementChild as HTMLElement;
	// A negative end is room the column still holds after something below the reader shrank.
	return (box.firstElementChild as HTMLElement).offsetHeight - box.offsetHeight;
}

/** The scroll position at the top. */
export function startTop(element: HTMLElement): number {
	if (!reversed(element)) return 0;
	// WebKit counts the growth beyond the old end in its scroll height, too. The top didn't move.
	const height =
		element.dataset.capped === undefined
			? element.scrollHeight
			: (element.firstElementChild as HTMLElement).offsetHeight;
	return Math.min(0, element.clientHeight - height);
}

/** How far `element`'s scroll position is from its end. */
export function fromEnd(element: HTMLElement): number {
	return endTop(element) - element.scrollTop;
}
