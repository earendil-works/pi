// The list's fallback where the browser has no scroll anchoring (Safari before 27; `plain-list.tsx`): the reader's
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

/** The reader's first visible rows in `rowsBox` (`scroller`'s rows, in order), never the top edge, which stays first. */
export function visibleRows(scroller: HTMLElement, rowsBox: HTMLElement): readonly KeptRow[] {
	const rows = rowsBox.children;
	const view = scroller.getBoundingClientRect().top;
	let low = 0;
	let high = rows.length;
	while (low < high) {
		const middle = (low + high) >> 1;
		if (rows[middle]!.getBoundingClientRect().bottom <= view) low = middle + 1;
		else high = middle;
	}
	const kept: KeptRow[] = [];
	for (let at = low; at < rows.length && kept.length < KEPT; at++) {
		const element = rows[at] as HTMLElement;
		if (element.dataset.rowKey === "edge") continue;
		kept.push({ element, anchor: element.dataset.scrollAnchor!, top: element.getBoundingClientRect().top - view });
	}
	return kept;
}

/** The scroll position that puts the first of `kept` still drawn back where it was; none where none moved. */
export function keptAt(scroller: HTMLElement, kept: readonly KeptRow[]): number | undefined {
	const row = kept.find((each) => each.element.isConnected && each.element.dataset.scrollAnchor === each.anchor);
	if (row === undefined) return undefined;
	const moved = row.element.getBoundingClientRect().top - scroller.getBoundingClientRect().top - row.top;
	return Math.abs(moved) < 0.5 ? undefined : scroller.scrollTop + moved;
}

/**
 * The reader's place by how far through a row they are: what survives a new width (a turned phone, a window made wider),
 * where a long message is half as high or twice, and the browser's own anchoring, which keeps the row's top at its
 * distance, would show the message before it or after. `at`: the scroll position it was read at.
 */
export type ReadPlace = { readonly row: KeptRow; readonly through: number; readonly at: number };

/** The reader's place now, by the first row they see; none with no row. */
export function readPlace(scroller: HTMLElement, rowsBox: HTMLElement): ReadPlace | undefined {
	const [row] = visibleRows(scroller, rowsBox);
	if (row === undefined) return undefined;
	const { height } = row.element.getBoundingClientRect();
	// Below the viewport's top the row starts in view: its distance is the place, not a share of the row.
	return { row, through: row.top < 0 && height > 0 ? -row.top / height : 0, at: scroller.scrollTop };
}

/** The scroll position that shows `place` again at the widths now; none where its row went, or it is there already. */
export function placeAt(scroller: HTMLElement, { row, through }: ReadPlace): number | undefined {
	if (!row.element.isConnected || row.element.dataset.scrollAnchor !== row.anchor) return undefined;
	const box = row.element.getBoundingClientRect();
	const wanted = through === 0 ? row.top : -through * box.height;
	const moved = box.top - scroller.getBoundingClientRect().top - wanted;
	return Math.abs(moved) < 0.5 ? undefined : scroller.scrollTop + moved;
}
