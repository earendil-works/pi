// Selected output in a terminal: the rows are not redrawn while it is selected, and it is copied as a terminal copies.
// A redraw replaces a changed row's spans, and a selection in them is gone (Chrome then also drops its handles and its
// Copy menu); so each change of the selection holds the rows for `SELECTION_HOLD_MS` more, and a selection that ends
// (Copy, a tap elsewhere) draws what arrived meanwhile at once.

/** Selected output stays drawn as it is for this long after the selection last changed, despite new output. */
const SELECTION_HOLD_MS = 15_000;

/** The selection over one terminal's `rows`; `onRelease` draws what the hold kept back. */
export class SelectionHold {
	readonly #rows: HTMLElement;
	readonly #onRelease: () => void;
	#held = false;
	#timer: ReturnType<typeof setTimeout> | undefined;

	constructor(rows: HTMLElement, onRelease: () => void) {
		this.#rows = rows;
		this.#onRelease = onRelease;
	}

	/** Whether the rows are to stay as drawn now. */
	get held(): boolean {
		return this.#held && this.selection() !== undefined;
	}

	/** The document's selection, when it is a range over the output rows. */
	selection(): Range | undefined {
		const selection = window.getSelection();
		if (selection === null || selection.isCollapsed || selection.rangeCount === 0) return undefined;
		const range = selection.getRangeAt(0);
		return range.intersectsNode(this.#rows) ? range : undefined;
	}

	/** The selection changed: hold the rows while it is over them, else draw again. */
	changed(): void {
		clearTimeout(this.#timer);
		if (this.selection() === undefined) {
			this.release();
			return;
		}
		this.#held = true;
		this.#timer = setTimeout(() => this.release(), SELECTION_HOLD_MS);
	}

	/** Draws again: the selection ended or expired, or the person typed, pasted or scrolled. */
	release(): void {
		clearTimeout(this.#timer);
		if (!this.#held) return;
		this.#held = false;
		this.#onRelease();
	}

	/** Stops the hold's timer. */
	stop(): void {
		clearTimeout(this.#timer);
	}

	/**
	 * Copies the selected output as a terminal does: a soft-wrapped line (a long command) as one line, without the
	 * blanks that fill each row to the terminal's width.
	 */
	copy(event: ClipboardEvent): void {
		const range = this.selection();
		if (range === undefined || event.clipboardData === null || !this.#rows.contains(range.commonAncestorContainer))
			return;
		const rows = [...this.#rows.children].filter((row) => range.intersectsNode(row));
		let text = "";
		for (const [index, row] of rows.entries()) {
			const part = document.createRange();
			part.selectNodeContents(row);
			if (row.contains(range.startContainer)) part.setStart(range.startContainer, range.startOffset);
			if (row.contains(range.endContainer)) part.setEnd(range.endContainer, range.endOffset);
			const last = index === rows.length - 1;
			if (row.hasAttribute("data-wrapped") && !last) text += part.toString();
			else text += part.toString().trimEnd() + (last ? "" : "\n");
		}
		event.preventDefault();
		event.clipboardData.setData("text/plain", text);
	}
}
