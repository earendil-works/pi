// How any list is measured, in the bench and in the app's own page alike: from its rows' elements (`data-row-key`) and what scrolls
// (`data-transcript-scroller`), never from what the list says of itself.

/** A page with a transcript, as far as measuring needs it told. */
export type Measured = {
	/** The selector all rows lie under. */
	readonly root: string;
	/** Where rows can be seen: the scroller's box, less what stands over it. */
	area(): { readonly top: number; readonly bottom: number; readonly left: number; readonly width: number };
	/** Whether the list follows its end, where it says so itself. */
	following?(): boolean | undefined;
	/** Whether an answer is being written. */
	writing(): boolean;
	/** The last row's key, drawn or not. */
	lastKey(): string | undefined;
};

let PAGE: Measured;

/** Everything below measures `page` from now on. */
export function measure(page: Measured): void {
	PAGE = page;
}

/**
 * Every row's wrapper that is in the page, top to bottom; of an answer that is one element with its blocks in it (`?answerRows=inside`), the
 * blocks': they are what the list draws and what a reader sees move.
 */
export function rows(): NodeListOf<HTMLElement> {
	return document.querySelectorAll<HTMLElement>(`${PAGE.root} :is([data-row-key]:not([data-blocks]), [data-block-key])`);
}

/** A row's key, or a block's. */
export function keyOf(row: HTMLElement): string | undefined {
	return row.dataset.rowKey ?? row.dataset.blockKey;
}

/** Where rows can be seen. */
export function area(): { readonly top: number; readonly bottom: number; readonly left: number; readonly width: number } {
	return PAGE.area();
}

/** How many px the last row's lower edge lies below the area's: 0 at the end, above 0 before it. */
export function atEnd(): number {
	const all = rows();
	const last = all[all.length - 1];
	return last === undefined ? 0 : last.getBoundingClientRect().bottom - area().bottom;
}

export function following(): boolean {
	const own = PAGE.following?.();
	if (own !== undefined) return own;
	const button = document.querySelector<HTMLElement>("[data-transcript-to-end]");
	return button === null ? Math.abs(atEnd()) < 4 : button.dataset.shown === undefined;
}

/** The first row with a part of it in the area, and where its top is from the area's. */
export function firstVisible(): { readonly key: string; readonly top: number } | undefined {
	const { top } = area();
	const all = rows();
	const row = all[firstAt(all, top)];
	return row === undefined ? undefined : { key: keyOf(row)!, top: row.getBoundingClientRect().top - top };
}

/** The first of `all` whose lower edge is below `top`. */
export function firstAt(all: NodeListOf<HTMLElement>, top: number): number {
	let low = 0;
	let high = all.length;
	while (low < high) {
		const middle = (low + high) >> 1;
		if (all[middle]!.getBoundingClientRect().bottom <= top) low = middle + 1;
		else high = middle;
	}
	return low;
}

/** Where row `key` is now, from the area's top; `undefined` once it isn't drawn. */
export function topOf(key: string): number | undefined {
	const row = document.querySelector(`${PAGE.root} :is([data-row-key="${CSS.escape(key)}"], [data-block-key="${CSS.escape(key)}"])`);
	return row === null ? undefined : row.getBoundingClientRect().top - area().top;
}

/**
 * Follows what the reader sees: each call answers how many px it went down (up: below 0) since the last one, by the first of the
 * rows in view then that is still the same element. By elements, never by keys: as an older page arrives, the run's row below the
 * chat's edge gives its key (`act:edge`) to another one. `undefined`: nothing seen before is left.
 */
export function track(): () => number | undefined {
	let kept: { readonly row: HTMLElement; readonly key: string | undefined; readonly top: number }[] = [];
	return () => {
		const view = area();
		const from = view.top;
		const still = kept.find(({ row, key }) => row.isConnected && keyOf(row) === key);
		const went = still === undefined ? undefined : still.row.getBoundingClientRect().top - from - still.top;
		const all = rows();
		kept = [];
		for (let at = firstAt(all, from); at < all.length && kept.length < 8; at++) {
			const row = all[at]!;
			const { top } = row.getBoundingClientRect();
			if (top >= view.bottom) break;
			// The chat's upper edge stays first as older rows come in below it: no one reads it.
			if (row.dataset.rowKey === "edge") continue;
			kept.push({ row, key: keyOf(row), top: top - from });
		}
		return went;
	};
}

/**
 * How many px of the code in view have no colour now, and how many of those are in the block being written, which the app colours
 * only once it is complete. By lines: a line of words without an element in it is uncoloured.
 */
export function uncoloured(): { readonly px: number; readonly written: number; readonly words: string | undefined } {
	const view = area();
	const all = rows();
	let px = 0;
	let written = 0;
	// What stands there without colour, the first of it: a name alone or a bracket has none to have.
	let words: string | undefined;
	const inView = (element: Element) => {
		const { top, bottom } = element.getBoundingClientRect();
		return Math.max(0, Math.min(bottom, view.bottom) - Math.max(top, view.top));
	};
	for (let at = firstAt(all, view.top); at < all.length; at++) {
		const row = all[at]!;
		if (row.getBoundingClientRect().top >= view.bottom) break;
		const blocks = row.querySelectorAll("pre > code");
		blocks.forEach((code, n) => {
			if (inView(code) === 0) return;
			let bare = 0;
			if (code.childElementCount === 0) bare = code.textContent!.trim() === "" ? 0 : inView(code);
			else
				for (const line of code.children)
					if (line.childElementCount === 0 && line.textContent!.trim() !== "") {
						const px = inView(line);
						bare += px;
						if (px > 0) words ??= `a piece of ${code.childElementCount}: ${line.textContent!.slice(0, 120)}`;
					}
			if (bare > 0) words ??= `no piece: ${code.textContent!.slice(0, 120)}`;
			if (PAGE.writing() && at === all.length - 1 && n === blocks.length - 1 && endsIn(row, code)) written += bare;
			else px += bare;
		});
	}
	return { px: Math.round(px), written: Math.round(written), words };
}

/**
 * How many px of the view show no content now, as the page knows it (what is laid out but not painted it can't know): `none`, where no
 * row is though the chat goes on there, and `asleep`, rows that only keep their room (`data-spare`, or `data-asleep` for any list).
 */
export function missing(): { readonly none: number; readonly asleep: number } {
	const view = area();
	const all = rows();
	let none = 0;
	let asleep = 0;
	// Down to where rows were seen; above the chat's upper edge and below its last row there is nothing to miss.
	let seen = all[0]?.dataset.rowKey === "edge" ? Math.max(view.top, all[0].getBoundingClientRect().top) : view.top;
	let last: HTMLElement | undefined;
	for (let at = firstAt(all, view.top); at < all.length; at++) {
		const row = all[at]!;
		const { top, bottom } = row.getBoundingClientRect();
		if (top >= view.bottom) break;
		none += Math.max(0, top - seen);
		if (row.dataset.spare !== undefined || row.dataset.asleep !== undefined) asleep += Math.min(bottom, view.bottom) - Math.max(top, view.top);
		seen = Math.max(seen, bottom);
		last = row;
	}
	if (last === undefined || keyOf(last) !== PAGE.lastKey()) none += Math.max(0, view.bottom - seen);
	return { none: Math.round(none), asleep: Math.round(asleep) };
}

/** Whether `code` is the last thing in `row`'s Markdown. */
export function endsIn(row: HTMLElement, code: Element): boolean {
	// A block inside an answer's one element is all Markdown itself.
	const text = (row.querySelector("[data-transcript-markdown]") ?? row).textContent!.trimEnd();
	return text.endsWith(code.textContent!.trimEnd());
}
