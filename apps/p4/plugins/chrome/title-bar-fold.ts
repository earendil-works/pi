// The title bar's fold: which of the page's items the bar shows and which fold into ⋯ (target §21 "The chrome").
// Items show in tree order within their place (`compareDocumentPosition` of their inert markers), not in mount order:
// a screen mounted later sits after its frame's items wherever it mounted. The bar's order is the start's items, then
// the end's. What doesn't fit folds one item at a time from the trailing end, the end's last item first, then back
// through the start's: the bar's first start item (its primary) never folds, nor do the chrome's own end pieces (the
// statuses, ⋯ and the account), so a crowded bar keeps `[first] … [⋯] [account]`. Each item renders into a container
// of its own; the fold moves the containers (into the start's row, the end's row, or a hidden holder while folded), so
// an item keeps its state whether shown or folded, and ⋯'s menu lists the folded ones (`title-bar-more.tsx`). A
// container is moved only when it is out of place: moving the element that has the focus would drop it.
//
// The host's controls over the bar (`HostRegions`) take room too: a piece that would overlap one moves past it (from
// the start) or before it (from the end), abutting it as the bar's controls abut each other.
// The room: the bar's width less the primary, the chrome's end pieces, the host's controls over it and the gaps
// between the bar's slots. A title
// takes only what the items leave (it drops its icon, then itself, as that room shrinks: title-bar.module.css), so it
// never makes an item fold. Folding only frees room when what folds is wider than ⋯: an item alone no wider than ⋯
// stays. An item's width is measured while it shows; a folded one keeps the width it had.
// Measured again when the bar or the end's slot change size (a resize, at once, before the frame is drawn), and in the
// next frame when an item's own size changes (measuring and moving the items from inside their own observation would
// leave the observer a loop). A bar not laid out (no width) folds nothing.

import { useLayoutEffect, useRef, useState } from "react";
import type { HostRegion, TitleBarEntry, TitleBarMenuEntry } from "./contract.web.ts";
import { freeOf, regionsOver } from "./shared-row.ts";
import { type RowSpan, widestFree } from "./title-row.ts";

/**
 * One item: the entry a bar's view gets (its id, its place, its `node` placing it), its key, its marker where it is
 * declared, the container its content renders into, and its entry in ⋯'s menu (the latest given).
 */
export type BarItem = TitleBarEntry & {
	/** Its key among the page's items, for a list of them. */
	readonly key: string;
	readonly marker: Element;
	readonly container: HTMLElement;
	readonly menu: () => TitleBarMenuEntry | undefined;
};

/** The bar's elements the fold reads and fills; `null` while not drawn. */
export type FoldElements = {
	readonly header: HTMLElement | null;
	readonly title: HTMLElement | null;
	/** Where the start's shown items stand, and the end's. */
	readonly start: HTMLElement | null;
	readonly end: HTMLElement | null;
	/** Where folded items wait: hidden. */
	readonly holder: HTMLElement | null;
	/** The slots include the fixed pieces (Home at the start, the statuses and account at the end). */
	readonly starting: HTMLElement | null;
	readonly ending: HTMLElement | null;
};

/**
 * Lays out `items` in the bar's `elements`, clear of the host's `regions` (see the file's head). Answers the folded
 * items, in the bar's order.
 */
export function useFold({
	elements,
	items,
	regions,
}: {
	readonly elements: FoldElements;
	readonly items: readonly BarItem[];
	readonly regions: readonly HostRegion[];
}): readonly BarItem[] {
	const [folded, setFolded] = useState<readonly BarItem[]>([]);
	// Each container's width when it last showed.
	const widths = useRef(new WeakMap<HTMLElement, number>());
	// The latest layout, for the observer's calls.
	const lay = useRef(() => {});
	lay.current = () => {
		const next = layOut(elements, items, regions, widths.current);
		setFolded((now) => (sameItems(now, next) ? now : next));
	};
	const { header, starting, ending, title } = elements;
	useLayoutEffect(() => lay.current());
	useLayoutEffect(() => {
		if (header === null) return;
		let frame = 0;
		const observer = new ResizeObserver((entries) => {
			if (entries.some((entry) => entry.target === header || entry.target === ending)) lay.current();
			else if (frame === 0)
				frame = requestAnimationFrame(() => {
					frame = 0;
					lay.current();
				});
		});
		for (const element of [header, starting, ending]) if (element !== null) observer.observe(element);
		if (title !== null && regions.length > 0) observer.observe(title);
		for (const item of items) observer.observe(item.container);
		return () => {
			observer.disconnect();
			cancelAnimationFrame(frame);
		};
	}, [header, starting, ending, title, items, regions]);
	return folded;
}

/** Places the items (see the file's head) and answers the folded ones. */
function layOut(
	elements: FoldElements,
	items: readonly BarItem[],
	regions: readonly HostRegion[],
	widths: WeakMap<HTMLElement, number>,
): BarItem[] {
	const { header, starting, start, end, holder, ending } = elements;
	if (header === null || starting === null || start === null || end === null || holder === null || ending === null)
		return [];
	// An item whose marker left the document is unmounting (its removal may commit with a layout of the items before).
	const live = items.filter((item) => item.marker.isConnected);
	const starts = live.filter((item) => item.place === "start").sort(byTreeOrder);
	const ends = live.filter((item) => item.place === "end").sort(byTreeOrder);
	// A container never measured shows in its row first, to be measured.
	for (const item of starts) if (!widths.has(item.container)) start.append(item.container);
	for (const item of ends) if (!widths.has(item.container)) end.append(item.container);
	for (const item of live) {
		const parent = item.container.parentElement;
		if (parent === start || parent === end) widths.set(item.container, item.container.getBoundingClientRect().width);
	}
	const [primary, ...rest] = starts;
	const foldable = [...rest, ...ends];
	const gap = gapOf(ending);
	const more = moreWidth(ending);
	const sizes = foldable.map((item) => widths.get(item.container) ?? 0);
	const bar = header.getBoundingClientRect();
	const blocking = regionsOver(bar, regions);
	const free = freeOf(bar, blocking);
	const primaryWidth = primary === undefined ? 0 : (widths.get(primary.container) ?? 0);
	const reserved = bar.width - free.reduce((sum, span) => sum + span.right - span.left, 0);
	const room = roomOf(header, starting, ending, primaryWidth) - reserved;
	const count = header.clientWidth === 0 ? 0 : foldCount(sizes, room, gap, more);
	const shown = foldable.slice(0, foldable.length - count);
	place(start, [...(primary === undefined ? [] : [primary]), ...shown.filter((item) => item.place === "start")]);
	place(
		end,
		shown.filter((item) => item.place === "end"),
	);
	const folded = foldable.slice(foldable.length - count);
	place(holder, folded);
	clearRegions(elements, blocking);
	if (elements.title !== null) fitTitle(elements.title, free, blocking.length > 0);
	return folded;
}

/**
 * A title is flexible, unlike the buttons. Let CSS size it between the buttons, then give it the widest continuous
 * part of that space left by the host. The shared row packs the title against the end, so cap its width too.
 */
function fitTitle(title: HTMLElement, free: readonly RowSpan[], blocked: boolean): void {
	title.style.marginLeft = "";
	title.style.marginRight = "";
	title.style.maxWidth = "";
	if (!blocked || title.childElementCount === 0) return;
	const box = title.getBoundingClientRect();
	const span = widestFree(free, box.left, box.right);
	if (span === undefined) {
		title.style.maxWidth = "0px";
		return;
	}
	if (span.left === box.left && span.right === box.right) return;
	title.style.marginLeft = `${span.left - box.left}px`;
	title.style.marginRight = `${box.right - span.right}px`;
	title.style.maxWidth = `${span.right - span.left}px`;
}

/**
 * Moves the bar's shown pieces clear of the regions over it (`blocking`): each piece of the start's slot that would
 * overlap one starts past it, each of the end's slot (the end's items, the statuses, ⋯, the account) ends before it,
 * abutting it as the bar's controls abut each other. Physical sides, as the host's regions are the window's. A
 * margin set by an earlier layout goes first.
 */
function clearRegions({ starting, start, end, holder, ending }: FoldElements, blocking: readonly RowSpan[]): void {
	if (starting === null || start === null || end === null || holder === null || ending === null) return;
	const starts = [
		...[...starting.children].filter((child) => child !== start && inFlow(child)),
		...start.children,
	].filter(isElement);
	const ends = [...end.children, ...[...ending.children].filter((child) => child !== end && inFlow(child))].filter(
		isElement,
	);
	for (const piece of [...starts, ...ends, ...[...holder.children].filter(isElement)]) {
		piece.style.marginLeft = "";
		piece.style.marginRight = "";
	}
	if (blocking.length === 0) return;
	for (const piece of starts)
		for (let tries = 0; tries <= blocking.length; tries += 1) {
			const box = piece.getBoundingClientRect();
			const hit = blocking.find((region) => region.left < box.right && region.right > box.left);
			if (box.width === 0 || hit === undefined) break;
			piece.style.marginLeft = `${(Number.parseFloat(piece.style.marginLeft) || 0) + hit.right - box.left}px`;
		}
	for (const piece of ends.reverse())
		for (let tries = 0; tries <= blocking.length; tries += 1) {
			const box = piece.getBoundingClientRect();
			const hit = blocking.find((region) => region.left < box.right && region.right > box.left);
			if (box.width === 0 || hit === undefined) break;
			piece.style.marginRight = `${(Number.parseFloat(piece.style.marginRight) || 0) + box.right - hit.left}px`;
		}
}

/** Whether `node` is an element of the page's (one the fold may move). */
function isElement(node: Element): node is HTMLElement {
	// The bar's children: the browser's, typed only as `Element`s.
	return node instanceof HTMLElement;
}

/** Orders two items by where their markers lie in the document. */
export function byTreeOrder(a: BarItem, b: BarItem): number {
	if (a.marker === b.marker) return 0;
	return a.marker.compareDocumentPosition(b.marker) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
}

/** Whether two lists hold the same items in the same order. */
function sameItems(a: readonly BarItem[], b: readonly BarItem[]): boolean {
	return a.length === b.length && a.every((item, at) => item === b[at]);
}

/** Puts `items`' containers first in `parent`, in order, moving only those out of place. */
function place(parent: HTMLElement, items: readonly BarItem[]): void {
	items.forEach((item, at) => {
		const there = parent.children[at] ?? null;
		if (there !== item.container) parent.insertBefore(item.container, there);
	});
}

/**
 * How many of the foldable items of `widths` (in the bar's order) fold, from the end, for the rest to show in `room`
 * (px), each with its `gap`: none when all fit; else as few as leave room for ⋯ (`more` wide, a gap with it); none, too,
 * when what would fold is no wider than ⋯, which would take its place and free nothing. An item of no width (empty)
 * takes no gap either.
 */
export function foldCount(widths: readonly number[], room: number, gap: number, more: number): number {
	const taken = (list: readonly number[]) => list.reduce((sum, width) => (width === 0 ? sum : sum + width + gap), 0);
	if (widths.length === 0 || taken(widths) <= room) return 0;
	let count = 1;
	while (count < widths.length && taken(widths.slice(0, widths.length - count)) + more + gap > room) count += 1;
	return taken(widths.slice(widths.length - count)) <= more + gap ? 0 : count;
}

/**
 * The room (px) the foldable items and ⋯ have, each with its gap: the bar's content box less the primary (`primary`
 * wide), the slots' fixed pieces and the gaps between the bar's slots.
 */
function roomOf(header: HTMLElement, starting: HTMLElement, ending: HTMLElement, primary: number): number {
	const style = getComputedStyle(header);
	const barGap = Number.parseFloat(style.columnGap) || 0;
	let room = header.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight);
	room -= primary + fixedWidth(starting) + fixedWidth(ending);
	// The bar's slots and the title laid out in its row, a gap between each two.
	const laid = [...header.children].filter(inFlow);
	return room - barGap * Math.max(0, laid.length - 1);
}

/** The slot's fixed pieces (Home, statuses or account), with the gaps between them. */
function fixedWidth(slot: HTMLElement): number {
	const gap = gapOf(slot);
	const pieces = [...slot.children].filter(
		(child) =>
			!child.hasAttribute("data-title-bar-row") && !child.hasAttribute("data-title-bar-more") && inFlow(child),
	);
	return (
		pieces.reduce((sum, piece) => sum + piece.getBoundingClientRect().width, 0) + gap * Math.max(0, pieces.length - 1)
	);
}

/** Whether `element` takes room in its flex row: drawn and not positioned out of the flow. */
function inFlow(element: Element): boolean {
	if (element.getClientRects().length === 0) return false;
	const position = getComputedStyle(element).position;
	return position !== "absolute" && position !== "fixed";
}

/** The gap (px) between a slot's pieces. */
function gapOf(slot: HTMLElement): number {
	return Number.parseFloat(getComputedStyle(slot).columnGap) || 0;
}

/** The room ⋯ takes, also while hidden. */
function moreWidth(ending: HTMLElement): number {
	const more = ending.querySelector("[data-title-bar-more]");
	return more === null ? 0 : Number.parseFloat(getComputedStyle(more).inlineSize) || 0;
}
