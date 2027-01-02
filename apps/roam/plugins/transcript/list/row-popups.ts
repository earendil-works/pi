// A plugin may open a menu or dialog in its own row rather than in a portal.
// A layer above it would put it behind later rows and the composer.

import styles from "./plain-list.module.css";

const POPUP = '[role="dialog"]:not([hidden]), [role="menu"]:not([hidden]), dialog[open]';

/** Leave the path from an open popup's row to the scroller free of the list's stacking contexts. */
export function watchRowPopups(root: HTMLElement): () => void {
	let frame = 0;
	let held: HTMLElement | undefined;
	const path: HTMLElement[] = [];
	function release() {
		for (const element of path) element.removeAttribute("data-row-popup");
		path.length = 0;
		held = undefined;
	}

	// Look only in the row the reader used, and only after a press or a focus.
	// A :has() on the column makes WebKit check every row as an answer grows.
	function check(row: HTMLElement, left: number) {
		if (root.contains(row) && row.querySelector(POPUP)) {
			if (row !== held) {
				release();
				held = row;
				// The paint groups stand in the column's shadow; the row itself is its direct child.
				const sheet = row.assignedSlot?.parentElement;
				if (sheet) {
					path.push(sheet);
					if (sheet.parentElement) path.push(sheet.parentElement);
				}
				path.push(row, row.parentElement!);
				for (const element of path) element.dataset.rowPopup = "";
			}
			frame = requestAnimationFrame(() => check(row, 0));
		} else if (left > 0) frame = requestAnimationFrame(() => check(row, left - 1));
		else release();
	}

	const heard = (event: Event) => {
		const row = (event.target as Element).closest<HTMLElement>(`.${styles.row}`);
		if (!row || !root.contains(row)) return;
		cancelAnimationFrame(frame);
		frame = requestAnimationFrame(() => check(row, 1));
	};
	const events = ["click", "contextmenu", "focusin"];
	for (const type of events) root.addEventListener(type, heard, true);
	return () => {
		for (const type of events) root.removeEventListener(type, heard, true);
		cancelAnimationFrame(frame);
		release();
	};
}
