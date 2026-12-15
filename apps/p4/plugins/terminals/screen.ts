// A terminal's screen in the DOM: its rows, the cursor, and a scrollbar while the rows shown are up in the scrollback.
// It knows which cells hold text: a long press there is the browser's selection, elsewhere the field's Paste menu.
// A row libghostty reports changed is drawn again only when its cells differ from what it shows: programs that repaint
// their whole screen at each key (or scroll it by a line) rewrite rows with what they held, and rebuilding a row's
// boxes, then laying them out and painting them, is most of a frame's cost.

import type { Cell, Frame, VtTerminal } from "./ghostty.ts";
import { drawRow } from "./row-drawing.ts";
import styles from "./terminal.module.css";

/** A cell's size in pixels. */
export type CellSize = { readonly width: number; readonly height: number };

/** The fewest columns and rows a terminal is sized to, and the most (the contract's `TerminalSize`). */
const MIN_COLS = 10;
const MIN_ROWS = 3;
const MAX_CELLS = 1000;

/** A terminal's rows, cursor and scrollbar inside `content`, the element in the terminal's font. */
export class Screen {
	readonly #content: HTMLElement;
	readonly #rows: HTMLElement;
	readonly #cursor: HTMLElement;
	readonly #scrollbar: HTMLElement;
	#cell: CellSize = { width: 8, height: 16 };
	/** The cells each row shows, by row, at `#drawnWidth` pixels a cell (boxes beyond ASCII take that width). */
	#drawn: (readonly Cell[])[] = [];
	#drawnWidth = 0;

	constructor(content: HTMLElement) {
		this.#content = content;
		this.#rows = document.createElement("div");
		this.#rows.className = styles.rows;
		this.#cursor = document.createElement("div");
		this.#cursor.className = styles.cursor;
		this.#cursor.hidden = true;
		this.#scrollbar = document.createElement("div");
		this.#scrollbar.className = styles.scrollbar;
		this.#scrollbar.hidden = true;
		content.replaceChildren(this.#rows, this.#cursor, this.#scrollbar);
	}

	/** The rows' element: the output a selection is taken from. */
	get rows(): HTMLElement {
		return this.#rows;
	}

	/** The cell's size, as last measured. */
	get cell(): CellSize {
		return this.#cell;
	}

	/** Measures the cell in the screen's font (again after a font or zoom change). */
	measure(): void {
		this.#cell = cellOf(this.#content);
		this.#content.style.setProperty("--cell-width", `${this.#cell.width}px`);
		this.#content.style.setProperty("--cell-height", `${this.#cell.height}px`);
	}

	/** How many columns and rows fit the screen. */
	size(): { readonly cols: number; readonly rows: number } {
		return cellsIn(this.#content, this.#cell);
	}

	/** Draws `frame` of `vt`; the cursor's place is handed to `onCursor` (the field follows it). */
	draw(frame: Frame, vt: VtTerminal, onCursor: (left: number, top: number) => void): void {
		const rows = this.#rows;
		while (rows.children.length < frame.rows) {
			const row = document.createElement("div");
			row.className = styles.row;
			rows.append(row);
		}
		while (rows.children.length > frame.rows) rows.lastElementChild?.remove();
		this.#drawn.length = Math.min(this.#drawn.length, frame.rows);
		if (this.#drawnWidth !== this.#cell.width) {
			this.#drawn = [];
			this.#drawnWidth = this.#cell.width;
		}
		const classes = { cell: styles.cell, block: `${styles.cell} ${styles.block}` };
		for (const { y, cells, wrapped } of frame.changed) {
			// Rows are only ever this screen's divs (made above).
			const row = rows.children[y] as HTMLElement | undefined;
			if (row === undefined) continue;
			const shown = this.#drawn[y];
			if (shown === undefined || !sameCells(shown, cells)) {
				drawRow(row, cells, this.#cell.width, classes);
				this.#drawn[y] = cells;
			}
			// Copying joins a soft-wrapped row with the next (`selection-hold.ts`).
			row.toggleAttribute("data-wrapped", wrapped);
		}
		this.#drawCursor(frame, onCursor);
		this.#drawScrollbar(vt);
	}

	/** Empties the screen (no terminal shown). */
	clear(): void {
		this.#rows.replaceChildren();
		this.#drawn = [];
		this.#cursor.hidden = true;
		this.#scrollbar.hidden = true;
	}

	/**
	 * Whether a character of the output is under the point `x`, `y` (in the window). Columns come from the row's boxes:
	 * an ASCII run has a character per column, any other box covers its cells (`row-drawing.ts`).
	 */
	textAt(x: number, y: number): boolean {
		const box = this.#rows.getBoundingClientRect();
		const row = this.#rows.children[Math.floor((y - box.top) / this.#cell.height)];
		const column = Math.floor((x - box.left) / this.#cell.width);
		let start = 0;
		for (const span of row?.children ?? []) {
			const text = span.textContent ?? "";
			// A box of cells has its width set (`row-drawing.ts`); a run has none.
			const boxed = (span as HTMLElement).style.width !== "";
			const width = boxed
				? Math.round(Number.parseFloat((span as HTMLElement).style.width) / this.#cell.width)
				: text.length;
			if (column < start + width) return /\S/.test(boxed ? text : (text[column - start] ?? ""));
			start += width;
		}
		return false;
	}

	#drawCursor(frame: Frame, onCursor: (left: number, top: number) => void): void {
		const cursor = frame.cursor;
		this.#cursor.hidden = cursor === undefined;
		if (cursor === undefined) return;
		const left = cursor.x * this.#cell.width;
		const top = cursor.y * this.#cell.height;
		this.#cursor.style.transform = `translate(${left}px, ${top}px)`;
		this.#cursor.dataset.style = cursor.style;
		if (cursor.color === undefined) this.#cursor.style.removeProperty("--cursor");
		else this.#cursor.style.setProperty("--cursor", `#${cursor.color.toString(16).padStart(6, "0")}`);
		onCursor(left, top);
	}

	#drawScrollbar(vt: VtTerminal): void {
		const { total, offset, length } = vt.scrollbar();
		const back = length > 0 && offset + length < total;
		this.#scrollbar.hidden = !back;
		if (!back) return;
		this.#scrollbar.style.top = `${(offset / total) * 100}%`;
		this.#scrollbar.style.height = `${Math.max((length / total) * 100, 4)}%`;
	}
}

/** Whether two rows of cells draw alike. */
function sameCells(a: readonly Cell[], b: readonly Cell[]): boolean {
	if (a.length !== b.length) return false;
	for (let i = 0; i < a.length; i++) {
		const x = a[i]!;
		const y = b[i]!;
		if (x.text !== y.text || x.width !== y.width || x.fg !== y.fg || x.bg !== y.bg || x.flags !== y.flags)
			return false;
	}
	return true;
}

/** The cell's size in `element`'s font: a run of 100 characters' width, the line's height. */
function cellOf(element: HTMLElement): CellSize {
	const probe = document.createElement("span");
	probe.textContent = "W".repeat(100);
	probe.style.visibility = "hidden";
	probe.style.position = "absolute";
	element.append(probe);
	const box = probe.getBoundingClientRect();
	probe.remove();
	const lineHeight = Number.parseFloat(getComputedStyle(element).lineHeight);
	return { width: box.width / 100 || 8, height: Number.isFinite(lineHeight) ? lineHeight : box.height || 16 };
}

/** How many cells of `cell` fit `element`'s content box, within a terminal's bounds. */
function cellsIn(element: HTMLElement, cell: CellSize): { readonly cols: number; readonly rows: number } {
	const style = getComputedStyle(element);
	const width = element.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight);
	const height = element.clientHeight - Number.parseFloat(style.paddingTop) - Number.parseFloat(style.paddingBottom);
	return {
		cols: Math.max(MIN_COLS, Math.min(MAX_CELLS, Math.floor(width / cell.width))),
		rows: Math.max(MIN_ROWS, Math.min(MAX_CELLS, Math.floor(height / cell.height))),
	};
}

/**
 * How many cells fit `element` in the terminal's font: a pane with no terminal shown sizes a new one so (its view
 * resizes it to its own box at once).
 */
export function cellsFor(element: HTMLElement): { readonly cols: number; readonly rows: number } {
	const probe = document.createElement("div");
	probe.className = styles.content;
	probe.style.position = "absolute";
	probe.style.inset = "0";
	probe.style.visibility = "hidden";
	element.append(probe);
	const cells = cellsIn(probe, cellOf(probe));
	probe.remove();
	return cells;
}
