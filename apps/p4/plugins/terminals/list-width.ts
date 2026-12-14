// The width of the Terminals pane's list as the person drags its border (or steps it with the arrow keys), kept per
// person on this device in a stored page slot (set once a drag ends, not at every move; a full storage keeps it for
// this page only, which the slot store handles); none kept: the list's own narrow default (its stylesheet's). The
// border is a splitter, its value the width laid out as a share of the pane (percent, with the range the stylesheet
// clamps it to: its minimum width, half the pane), measured whenever the list's or the pane's box changes size (the
// pane resized clamps it too).

import { nullable, num } from "@earendil-works/p4/v1";
import { usePageSlot } from "@earendil-works/p4/v1/web";
import { type KeyboardEvent, type PointerEvent, useLayoutEffect, useState } from "react";
import { terminalsWeb } from "./web-plugin.ts";

/** The splitter's value and range: the list's width laid out and its least and most, in percent of the pane. */
export type SplitterRange = { readonly now: number; readonly min: number; readonly max: number };

/**
 * The list's width (px; `undefined`: the default), what it measures now (`measured`, for the splitter's value: the
 * default's once laid out), and the splitter's handlers.
 */
export type ListWidth = {
	readonly width: number | undefined;
	readonly measured: SplitterRange;
	readonly onPointerDown: (event: PointerEvent<HTMLElement>) => void;
	readonly onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
};

/** The width the person set (px; `null`: the default; 0 kept as 0, the stylesheet clamping it to its minimum). */
const Width = terminalsWeb.pageSlot<number | null>("list-width", {
	initial: null,
	stored: { version: 1, schema: nullable(num()) },
});

/** How far an arrow key moves the border (px). */
const KEY_STEP = 16;

/** The list's width and how its splitter changes it; `list` is the list's element, measured when a drag starts. */
export function useListWidth(list: { readonly current: HTMLElement | null }): ListWidth {
	const [kept, keep] = usePageSlot(Width);
	// While a drag moves the border: its width, the slot set once it ends.
	const [dragged, setDragged] = useState<number | undefined>(undefined);
	const [measured, setMeasured] = useState<SplitterRange>(UNMEASURED);
	// The splitter says the width laid out: the default's, or one the stylesheet clamped (also when the pane resizes).
	useLayoutEffect(() => {
		const element = list.current;
		const pane = element?.parentElement;
		if (element === null || pane === null || pane === undefined) return;
		const measure = () => setMeasured((before) => sameRange(before, rangeOf(element, pane)));
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		observer.observe(pane);
		return () => observer.disconnect();
	}, [list]);
	return {
		width: dragged ?? kept ?? undefined,
		measured,
		onPointerDown: (event) => {
			const element = list.current;
			if (event.button !== 0 || element === null) return;
			event.preventDefault();
			const handle = event.currentTarget;
			handle.setPointerCapture(event.pointerId);
			const from = event.clientX;
			const start = element.getBoundingClientRect().width;
			// The list is at the pane's end: a drag towards the start widens it.
			const move = (moved: globalThis.PointerEvent) => setDragged(Math.max(0, start - (moved.clientX - from)));
			const end = (ended: globalThis.PointerEvent) => {
				handle.removeEventListener("pointermove", move);
				handle.removeEventListener("pointerup", end);
				handle.removeEventListener("pointercancel", end);
				keep(Math.max(0, start - (ended.clientX - from)));
				setDragged(undefined);
			};
			handle.addEventListener("pointermove", move);
			handle.addEventListener("pointerup", end);
			handle.addEventListener("pointercancel", end);
		},
		onKeyDown: (event) => {
			const step = { ArrowLeft: KEY_STEP, ArrowRight: -KEY_STEP }[event.key];
			const element = list.current;
			if (step === undefined || element === null) return;
			event.preventDefault();
			keep(Math.max(0, element.getBoundingClientRect().width + step));
		},
	};
}

/** Before the first measure: nothing laid out. */
const UNMEASURED: SplitterRange = { now: 0, min: 0, max: 50 };

/** The most the list takes of its pane, in percent: its stylesheet's `max-inline-size`. */
const MAX_SHARE = 50;

/** `element`'s width in its `pane` as the splitter says it (see `SplitterRange`). */
function rangeOf(element: HTMLElement, pane: HTMLElement): SplitterRange {
	const whole = pane.getBoundingClientRect().width;
	if (whole === 0) return UNMEASURED;
	const share = (px: number) => Math.round((px / whole) * 100);
	const least = Number.parseFloat(getComputedStyle(element).minInlineSize);
	return {
		now: share(element.getBoundingClientRect().width),
		min: Number.isFinite(least) ? Math.min(share(least), MAX_SHARE) : 0,
		max: MAX_SHARE,
	};
}

/** `before` when `now` says the same, else `now`. */
function sameRange(before: SplitterRange, now: SplitterRange): SplitterRange {
	return before.now === now.now && before.min === now.min && before.max === now.max ? before : now;
}
