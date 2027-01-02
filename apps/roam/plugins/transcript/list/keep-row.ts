// The list's fallback where it doesn't count on scroll anchoring (Safari; `plain-list.tsx`): the reader's
// first visible row, and the one scroll position that puts it back where it was once rows around it changed. The
// scroller stands on its end there, so only rows below the reader (an answer streaming) move it. Only ever written at
// rest: iOS undoes a position written under a finger or a fling and stops the fling, and macOS draws it for a frame
// and goes on from where it was.

import styles from "./plain-list.module.css";

/** In WebKit a plugin can put its own element among the rows. Count only the rows for the list's indices. */
export function rowElements(box: Element): HTMLCollectionOf<HTMLElement> {
	// The list's row wrappers are divs, including its edge.
	return (
		box.hasAttribute("data-layered") ? box.getElementsByClassName(styles.row) : box.children
	) as HTMLCollectionOf<HTMLElement>;
}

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
	const rows = rowElements(rowsBox);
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
		const element = rows[at]!;
		if (element.dataset.rowKey === "edge") continue;
		kept.push({ element, anchor: element.dataset.scrollAnchor!, top: element.getBoundingClientRect().top - view });
	}
	return kept;
}

/**
 * The first of `kept` still drawn as the row it was. An answer takes another anchor as it is committed, in the same element:
 * `names` says whether the row drawn under an anchor now is known by an earlier one too.
 */
export function firstKept(
	kept: readonly KeptRow[],
	names: (anchor: string, earlier: string) => boolean,
): KeptRow | undefined {
	return kept.find(({ element, anchor }) => {
		const now = element.dataset.scrollAnchor!;
		return element.isConnected && (now === anchor || names(now, anchor));
	});
}

/** The scroll position that puts the first of `kept` still drawn back where it was; none where none moved. */
export function keptAt(
	scroller: HTMLElement,
	kept: readonly KeptRow[],
	names: (anchor: string, earlier: string) => boolean = () => false,
): number | undefined {
	const row = firstKept(kept, names);
	if (row === undefined) return undefined;
	const moved = row.element.getBoundingClientRect().top - scroller.getBoundingClientRect().top - row.top;
	return Math.abs(moved) < 0.5 ? undefined : scroller.scrollTop + moved;
}
