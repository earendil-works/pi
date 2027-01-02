// The scroll positions of the list's two edges (`plain-list.tsx`). Where the list doesn't count on scroll anchoring
// (Safari) the scroller stands on its end (`data-reversed`: `flex-direction: column-reverse`), so rows coming or
// changing above the reader move nothing on screen with no write; its scroll position is then 0 at the end and
// negative above it. While reading during a run the column holds the end the reader left (`data-capped`):
// its scrollable overflow is the positive distance from that old end to the new one. Elsewhere 0 is the top.

/** Whether the browser really scrolls past zero to the overflow below a reversed column. */
export function scrollsPastZero(): boolean {
	// No style query for this. A scrollHeight that includes the overflow isn't
	// enough: Chromium reports the height but won't scroll there.
	const probe = document.createElement("div");
	probe.style.cssText =
		"position:fixed;visibility:hidden;display:flex;flex-direction:column-reverse;overflow:auto;width:8px;height:4px";
	const column = document.createElement("div");
	column.style.cssText = "height:12px;flex:none;margin-block-end:-4px";
	probe.append(column);
	document.body.append(probe);
	probe.scrollTo(0, 1);
	const reaches = probe.scrollTop > 0;
	probe.remove();
	return reaches;
}

/** Whether `element` stands on its end (`data-reversed`). */
export function reversed(element: HTMLElement): boolean {
	return element.dataset.reversed !== undefined;
}

/** The scroll position at the end. */
export function endTop(element: HTMLElement): number {
	if (!reversed(element)) return element.scrollHeight - element.clientHeight;
	if (element.dataset.capped === undefined) return 0;
	// Keep the fraction: on a later scroll WebKit may report this position truncated.
	if (element.dataset.scrollEnd !== undefined) return Number(element.dataset.scrollEnd);
	const box = element.firstElementChild as HTMLElement;
	return box.scrollHeight - box.clientHeight;
}

/** The scroll position at the top. */
export function startTop(element: HTMLElement): number {
	if (!reversed(element)) return 0;
	if (element.dataset.scrollEnd !== undefined)
		return Math.min(0, element.clientHeight - element.scrollHeight + Math.max(0, endTop(element)));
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
