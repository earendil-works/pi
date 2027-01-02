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
export type KeptRow = {
	readonly element: HTMLElement;
	readonly anchor: string;
	readonly top: number;
	/** How far the rows box goes on below the viewport of the row at the viewport's top: its top down to the end, less the viewport. */
	readonly below: number;
};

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
	const end = rowsBox.getBoundingClientRect().bottom;
	const scale = scaleOf(scroller);
	const kept: KeptRow[] = [];
	for (let at = low; at < rows.length && kept.length < KEPT; at++) {
		const element = rows[at] as HTMLElement;
		if (element.dataset.rowKey === "edge") continue;
		const top = element.getBoundingClientRect().top;
		kept.push({
			element,
			anchor: element.dataset.scrollAnchor!,
			top: top - view,
			below: (end - top) / scale - scroller.clientHeight,
		});
	}
	return kept;
}

/** The scroll position that puts the first of `kept` still drawn back where it was; none where none moved. */
export function keptAt(scroller: HTMLElement, kept: readonly KeptRow[]): number | undefined {
	const row = still(kept);
	if (row === undefined) return undefined;
	const moved = row.element.getBoundingClientRect().top - scroller.getBoundingClientRect().top - row.top;
	return Math.abs(moved) < 0.5 ? undefined : scroller.scrollTop + moved;
}

/**
 * How much came below the first of `kept` still drawn since it was read, in pixels; less than 0: it got shorter there. A
 * viewport that got lower (a keyboard coming up) counts as grown: as much more lies below it.
 */
export function grownBelow(scroller: HTMLElement, rowsBox: HTMLElement, kept: readonly KeptRow[]): number {
	const row = still(kept);
	if (row === undefined) return 0;
	const grown =
		(rowsBox.getBoundingClientRect().bottom - row.element.getBoundingClientRect().top) / scaleOf(scroller) -
		scroller.clientHeight -
		row.below;
	return Math.abs(grown) < 0.5 ? 0 : grown;
}

/**
 * How many pixels on screen one of the layout's takes: a plugin may draw the transcript scaled (`transform: scale`), and
 * only what is read from the screen is. By the scroller's width, which no row changes, so that two readings compare; its
 * layout width is rounded, so nearly 1 is 1.
 */
function scaleOf(scroller: HTMLElement): number {
	const scale = scroller.getBoundingClientRect().width / scroller.offsetWidth;
	return Math.abs(scale - 1) < 0.01 || !Number.isFinite(scale) ? 1 : scale;
}

/** The first of `kept` still drawn, its element the same row's. */
function still(kept: readonly KeptRow[]): KeptRow | undefined {
	return kept.find((each) => each.element.isConnected && each.element.dataset.scrollAnchor === each.anchor);
}
