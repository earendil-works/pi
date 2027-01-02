// The list's fallback where it doesn't count on scroll anchoring (Safari; `plain-list.tsx`): the reader's
// first visible row, and the one scroll position that puts it back where it was once rows around it changed. The
// scroller stands on its end there, so only rows below the reader (an answer streaming) move it. Only ever written at
// rest: iOS undoes a position written under a finger or a fling and stops the fling, and macOS draws it for a frame
// and goes on from where it was.

/**
 * A row the reader sees: its element, its anchor and its top in the scroller's viewport, from the viewport's top. The
 * row is its element only while that holds its anchor: a run's row is keyed after the row before it, so as an earlier
 * page arrives above, the run before it takes its key and its element, in its place.
 */
export type KeptRow = { readonly element: HTMLElement; readonly anchor: string; readonly top: number };

/** How many rows from the first visible one on are kept (a row can leave: a gap filled, a run's row keyed anew). */
const KEPT = 3;

/**
 * The reader's first visible rows in `scroller`, never the top edge, which stays first. Its rows lie in `boxes`, in
 * order: groups of them (`groups.ts`). Only rows in view are measured: reading one the browser skips would have it laid
 * out after all.
 */
export function visibleRows(scroller: HTMLElement, boxes: ArrayLike<Element>): readonly KeptRow[] {
	const view = scroller.getBoundingClientRect().top;
	const kept: KeptRow[] = [];
	for (let box = firstBelow(boxes, view); box < boxes.length && kept.length < KEPT; box++) {
		const rows = boxes[box]!.children;
		for (let at = firstBelow(rows, view); at < rows.length && kept.length < KEPT; at++) {
			const element = rows[at] as HTMLElement;
			kept.push({ element, anchor: element.dataset.scrollAnchor!, top: element.getBoundingClientRect().top - view });
		}
	}
	return kept;
}

/** The first of `boxes`, in order down the page, that reaches below `line`. */
function firstBelow(boxes: ArrayLike<Element>, line: number): number {
	let low = 0;
	let high = boxes.length;
	while (low < high) {
		const middle = (low + high) >> 1;
		if (boxes[middle]!.getBoundingClientRect().bottom <= line) low = middle + 1;
		else high = middle;
	}
	return low;
}

/** The scroll position that puts the first of `kept` still drawn back where it was; none where none moved. */
export function keptAt(scroller: HTMLElement, kept: readonly KeptRow[]): number | undefined {
	const row = kept.find((each) => each.element.isConnected && each.element.dataset.scrollAnchor === each.anchor);
	if (row === undefined) return undefined;
	const moved = row.element.getBoundingClientRect().top - scroller.getBoundingClientRect().top - row.top;
	return Math.abs(moved) < 0.5 ? undefined : scroller.scrollTop + moved;
}
