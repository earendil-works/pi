// The window's top row an app shares (`appView`'s `chrome: "shared"`, on a desktop), as what is drawn in it reads it
// (target §21 "The chrome"). What is taken in the row is the union of its regions: the host's (everything outside the
// titlebar area's span), the chrome's items at the row's right end, and what an app's shell adds (a control it puts in
// the row, `useTitleRowRegion`); the row's free space is the row less its regions. A region is an element whose box is
// taken out, the bar's gap kept around it. The chrome's frame gives the row in that form only (`null` otherwise: a
// phone, an app under a bar of the chrome's own, a failed view), through a named context, so every plugin's copy of the
// chrome's contract reads the one the frame provides.

import { namedContext } from "@earendil-works/p4/v1/web";
import { useContext, useLayoutEffect } from "react";
import { chromePlugin } from "./plugin.ts";

/** A horizontal span in the viewport's CSS pixels, from its left edge to its right: physical, as the host's area. */
export type RowSpan = { readonly left: number; readonly right: number };

/** The window's top row an app shares, while the chrome draws it so. */
export type TitleRow = {
	/** The row's free spans now, left to right: the titlebar area's span (a browser's: the window's) less every region. */
	readonly free: () => readonly RowSpan[];
	/** Calls `changed` when the host moves the row, a box resizes or a region comes or goes; the answer stops it. */
	readonly watch: (changed: () => void) => () => void;
	/** Takes `element`'s box out of the row's free space; the answer gives it back. */
	readonly take: (element: HTMLElement) => () => void;
};

/** The row the chrome's frame provides in its row form; `null` everywhere else. */
export const TitleRowContext = namedContext<TitleRow | null>(chromePlugin.id("title-row"), null);

/** The window's top row the app drawing the page shares, `null` where it shares none (see the file's head). */
export function useTitleRow(): TitleRow | null {
	return useContext(TitleRowContext);
}

/**
 * While mounted, `element` is a region of the row (an app shell's control in it): the row's free space keeps out of
 * its box. Nothing where no app shares the row.
 */
export function useTitleRowRegion(element: HTMLElement | null): void {
	const row = useTitleRow();
	useLayoutEffect(() => (row === null || element === null ? undefined : row.take(element)), [row, element]);
}

/** How much of `free` lies within `left`..`right`, in pixels. */
export function freeWithin(free: readonly RowSpan[], left: number, right: number): number {
	let width = 0;
	for (const span of free) width += Math.max(0, Math.min(span.right, right) - Math.max(span.left, left));
	return width;
}

/** The widest of `free` within `left`..`right`, cut to them; `undefined` where none of it lies there. */
export function widestFree(free: readonly RowSpan[], left: number, right: number): RowSpan | undefined {
	let widest: RowSpan | undefined;
	for (const span of free) {
		const cut = { left: Math.max(span.left, left), right: Math.min(span.right, right) };
		if (cut.right <= cut.left) continue;
		if (widest === undefined || cut.right - cut.left > widest.right - widest.left) widest = cut;
	}
	return widest;
}
