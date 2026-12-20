// The chrome's side of the row an app shares (`TitleRow`, title-row.ts): the bar, which in its row form spans the
// titlebar area's part of the row (the window's whole width in a browser), and the regions taken in it. The row's free
// space is measured when asked, never kept: the bar's box less each region's, the bar's own gap around each. Its
// readers hear when the host moves the titlebar area, a box resizes or a region comes or goes. A region that moves
// on its own without resizing is read anew at the next change.

import { useLayoutEffect, useState } from "react";
import type { HostRegion } from "./contract.web.ts";
import type { RowSpan, TitleRow } from "./title-row.ts";

/** The row of one frame: the bar the frame lays over it and the regions taken in it. */
export class SharedRow implements TitleRow {
	#bar: HTMLElement | null = null;
	#host: readonly HostRegion[] = [];
	readonly #regions = new Set<HTMLElement>();
	readonly #watchers = new Set<() => void>();
	/** Watching the boxes while the frame shows the row (`start`). */
	#observer: ResizeObserver | undefined;

	/** Measures the row's free space now (`TitleRow.free`). */
	readonly free = (): readonly RowSpan[] => {
		const bar = this.#bar;
		if (bar === null) return [];
		const row = bar.getBoundingClientRect();
		// The bar's gap, its items' distance from the row's other contents (a length: `normal` only outside the frame).
		const gap = Number.parseFloat(getComputedStyle(bar).columnGap) || 0;
		const taken = regionsOver(row, this.#host);
		for (const region of this.#regions) {
			// A region drawn nowhere (`display: none`, an empty slot) takes nothing.
			if (region.getClientRects().length === 0) continue;
			const box = region.getBoundingClientRect();
			if (box.width === 0 || box.bottom <= row.top || box.top >= row.bottom) continue;
			taken.push({ left: box.left - gap, right: box.right + gap });
		}
		return freeOf({ left: row.left, right: row.right }, taken);
	};

	/** Calls `changed` at each change (`TitleRow.watch`). */
	readonly watch = (changed: () => void): (() => void) => {
		this.#watchers.add(changed);
		return () => {
			this.#watchers.delete(changed);
		};
	};

	/** Takes `element` out of the free space (`TitleRow.take`). */
	readonly take = (element: HTMLElement): (() => void) => {
		this.#regions.add(element);
		this.#observer?.observe(element);
		this.#changed();
		return () => {
			this.#regions.delete(element);
			this.#observer?.unobserve(element);
			this.#changed();
		};
	};

	/** The bar laid over the row, `bar`, from now; the answer lets it go. */
	place(bar: HTMLElement, host: readonly HostRegion[]): () => void {
		this.#bar = bar;
		this.#host = host;
		this.#observer?.observe(bar);
		this.#changed();
		return () => {
			if (this.#bar !== bar) return;
			this.#observer?.unobserve(bar);
			this.#bar = null;
			this.#host = [];
			this.#changed();
		};
	}

	/** Watches the host's titlebar origin and the bar's and regions' sizes; the answer stops both watches. */
	start(): () => void {
		const observer = new ResizeObserver(() => this.#changed());
		if (this.#bar !== null) observer.observe(this.#bar);
		for (const region of this.#regions) observer.observe(region);
		this.#observer = observer;
		// The host can move the whole bar without resizing a box. Read only the bridge's inline origin
		// before asking watchers to measure: other root style changes need no extra layout.
		const root = document.documentElement;
		let x = root.style.getPropertyValue("--titlebar-area-x");
		let y = root.style.getPropertyValue("--titlebar-area-y");
		const origin = new MutationObserver(() => {
			const nextX = root.style.getPropertyValue("--titlebar-area-x");
			const nextY = root.style.getPropertyValue("--titlebar-area-y");
			if (nextX === x && nextY === y) return;
			x = nextX;
			y = nextY;
			this.#changed();
		});
		origin.observe(root, { attributeFilter: ["style"] });
		return () => {
			origin.disconnect();
			observer.disconnect();
			if (this.#observer === observer) this.#observer = undefined;
		};
	}

	#changed(): void {
		for (const changed of this.#watchers) changed();
	}
}

/** The row of the frame, watched while `shown` (the frame's row form); `null` while not. */
export function useSharedRow(shown: boolean): SharedRow | null {
	const [row] = useState(() => new SharedRow());
	useLayoutEffect(() => (shown ? row.start() : undefined), [row, shown]);
	return shown ? row : null;
}

/** The controls that intersect this row, clipped to its physical edges. */
export function regionsOver(row: DOMRect, regions: readonly HostRegion[]): RowSpan[] {
	return regions
		.filter(
			(region) =>
				region.width > 0 &&
				region.height > 0 &&
				region.x < row.right &&
				region.x + region.width > row.left &&
				region.y < row.bottom &&
				region.y + region.height > row.top,
		)
		.map((region) => ({ left: Math.max(row.left, region.x), right: Math.min(row.right, region.x + region.width) }));
}

/** `row` less every span of `taken` (they may overlap and come in any order), left to right. */
export function freeOf(row: RowSpan, taken: readonly RowSpan[]): readonly RowSpan[] {
	const free: RowSpan[] = [];
	let from = row.left;
	for (const span of [...taken].sort((a, b) => a.left - b.left)) {
		if (span.left > from) free.push({ left: from, right: Math.min(span.left, row.right) });
		from = Math.max(from, span.right);
		if (from >= row.right) break;
	}
	if (from < row.right) free.push({ left: from, right: row.right });
	return free.filter((span) => span.right > span.left);
}
