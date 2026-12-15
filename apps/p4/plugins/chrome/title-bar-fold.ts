// The title bar's fold: which of the page's items the bar shows and which fold into ⋯ (target §21 "The chrome").
// Items show in tree order, each where its inert marker lies (`compareDocumentPosition`), not in mount order: a screen
// mounted later sits after its frame's items wherever it mounted. What doesn't fit folds from the end, the deepest and
// last declared first, so the frame's items, the same on every screen, keep their place. Each item renders into a
// container of its own; the fold moves the containers (into the row, ⋯'s panel, or a hidden holder while ⋯ is
// closed), so an item keeps its state whether shown or folded. A container is moved only when it is out of place:
// moving the element that has the focus would drop it.
//
// The room: the bar's width less the chrome's items (the start's at its own width: it gives way only once everything
// folded and the title has none left) and a least room for the title (it gives way before any item folds, but only
// down to that). An item's width is measured while it shows; a folded one keeps the width it had.
// Measured again when the bar or the chrome's items change size (a resize, at once, before the frame is drawn), and in
// the next frame when an item's own size changes (measuring and moving the items from inside their own observation
// would leave the observer a loop). A bar not laid out (no width) folds nothing.

import { useLayoutEffect, useRef, useState } from "react";

/** One item: its marker where it is declared, and the container its content renders into. */
export type BarItem = { readonly marker: Element; readonly container: HTMLElement };

/** The bar's elements the fold reads and fills; `null` while not drawn. */
export type FoldElements = {
	readonly header: HTMLElement | null;
	/** The chrome's start items, and `lead` in it: where an app's first item goes when it places the chrome's own. */
	readonly start: HTMLElement | null;
	readonly lead: HTMLElement | null;
	readonly row: HTMLElement | null;
	/** Where folded items wait while ⋯ is closed: hidden. */
	readonly holder: HTMLElement | null;
	readonly end: HTMLElement | null;
	/** ⋯'s panel while it is open. */
	readonly panel: HTMLElement | null;
};

/**
 * Lays out `items` in the bar's `elements` (see the file's head); `leads`: the first item leads the bar (an app placing
 * the chrome's items itself), `titled`: a title shows. Answers how many items are folded.
 */
export function useFold({
	elements,
	items,
	leads,
	titled,
}: {
	readonly elements: FoldElements;
	readonly items: readonly BarItem[];
	readonly leads: boolean;
	readonly titled: boolean;
}): number {
	const [folded, setFolded] = useState(0);
	// Each container's width when it last showed in the row.
	const widths = useRef(new WeakMap<HTMLElement, number>());
	// The latest layout, for the observer's calls.
	const lay = useRef(() => {});
	lay.current = () => setFolded(layOut(elements, items, leads, titled, widths.current));
	const { header, start, end } = elements;
	useLayoutEffect(() => lay.current());
	useLayoutEffect(() => {
		if (header === null) return;
		let frame = 0;
		const observer = new ResizeObserver((entries) => {
			if (entries.some((entry) => entry.target === header || entry.target === start || entry.target === end))
				lay.current();
			else if (frame === 0)
				frame = requestAnimationFrame(() => {
					frame = 0;
					lay.current();
				});
		});
		for (const element of [header, start, end]) if (element !== null) observer.observe(element);
		for (const item of items) observer.observe(item.container);
		return () => {
			observer.disconnect();
			cancelAnimationFrame(frame);
		};
	}, [header, start, end, items]);
	return folded;
}

/** Places the items (see the file's head) and answers how many folded. */
function layOut(
	elements: FoldElements,
	items: readonly BarItem[],
	leads: boolean,
	titled: boolean,
	widths: WeakMap<HTMLElement, number>,
): number {
	const { header, lead, row, holder, panel } = elements;
	if (header === null || lead === null || row === null || holder === null) return 0;
	// An item whose marker left the document is unmounting (its removal may commit with a layout of the items before).
	const sorted = items.filter((item) => item.marker.isConnected).sort(byTreeOrder);
	const first = leads ? sorted.slice(0, 1) : [];
	const rest = sorted.slice(first.length);
	place(lead, first);
	// A container never measured shows in the row first, to be measured.
	for (const item of rest) if (!widths.has(item.container)) row.append(item.container);
	for (const item of rest)
		if (item.container.parentElement === row)
			widths.set(item.container, item.container.getBoundingClientRect().width);
	const shown =
		header.clientWidth === 0
			? rest.length
			: shownCount(
					rest.map((item) => widths.get(item.container) ?? 0),
					roomOf(elements, header, titled),
					gapOf(row),
					moreWidth(header),
				);
	place(row, rest.slice(0, shown));
	place(panel ?? holder, rest.slice(shown));
	return rest.length - shown;
}

/** Orders two items by where their markers lie in the document. */
function byTreeOrder(a: BarItem, b: BarItem): number {
	if (a.marker === b.marker) return 0;
	return a.marker.compareDocumentPosition(b.marker) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
}

/** Puts `items`' containers first in `parent`, in order, moving only those out of place. */
function place(parent: HTMLElement, items: readonly BarItem[]): void {
	items.forEach((item, at) => {
		const there = parent.children[at] ?? null;
		if (there !== item.container) parent.insertBefore(item.container, there);
	});
}

/**
 * How many of the items of `widths` show in `room` (px), `gap` apart: all when they fit, else as many as fit with ⋯
 * (`more` wide, a gap before it) after them. An item of no width (empty) takes no gap either.
 */
export function shownCount(widths: readonly number[], room: number, gap: number, more: number): number {
	const taken = (count: number) =>
		widths.slice(0, count).reduce((sum, width) => (width === 0 ? sum : sum + width + gap), 0);
	if (taken(widths.length) - gap <= room) return widths.length;
	let count = widths.length;
	while (count > 0 && taken(count) + more > room) count -= 1;
	return count;
}

/** The title's least room: it gives way before any item folds, down to this (rem). */
const TITLE_LEAST = 5;

/** The room (px) the items have: the bar's content box less the shown slots, their gaps, and the title's least. */
function roomOf(elements: FoldElements, header: HTMLElement, titled: boolean): number {
	const style = getComputedStyle(header);
	const gap = Number.parseFloat(style.columnGap) || 0;
	let room = header.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight);
	for (const slot of [elements.start, elements.end])
		if (slot !== null && slot.getClientRects().length > 0) room -= ownWidth(slot) + gap;
	// The gap between the title and the items.
	room -= gap;
	if (titled) room -= TITLE_LEAST * Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
	return room;
}

/** `slot`'s width (px) where it doesn't give way, as it has with room. */
function ownWidth(slot: HTMLElement): number {
	const shrink = slot.style.flexShrink;
	slot.style.flexShrink = "0";
	const width = slot.getBoundingClientRect().width;
	slot.style.flexShrink = shrink;
	return width;
}

/** The gap (px) between the row's items: its slot's (the row lays its items out as the slot's own). */
function gapOf(row: HTMLElement): number {
	const slot = row.parentElement;
	return slot === null ? 0 : Number.parseFloat(getComputedStyle(slot).columnGap) || 0;
}

/** ⋯'s width (px): its stylesheet's, also while it is hidden. */
function moreWidth(header: HTMLElement): number {
	const more = header.querySelector("[data-title-bar-more]");
	return more === null ? 0 : Number.parseFloat(getComputedStyle(more).inlineSize) || 0;
}
