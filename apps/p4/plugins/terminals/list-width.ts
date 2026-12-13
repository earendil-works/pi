// The width of the Terminals pane's list as the person drags its border (or steps it with the arrow keys), kept per
// browser in its storage (a full storage keeps it for this page only); none kept: the list's own narrow default (its
// stylesheet's). The border is a splitter, its value the width laid out, measured whenever the list's box changes size
// (the pane resized clamps it too).

import { type KeyboardEvent, type PointerEvent, useLayoutEffect, useState } from "react";
import { terminalsPlugin } from "./plugin.ts";

/**
 * The list's width (px; `undefined`: the default), what it measures now (px, for the splitter's value: the default's
 * once laid out), and the splitter's handlers.
 */
export type ListWidth = {
	readonly width: number | undefined;
	readonly measured: number;
	readonly onPointerDown: (event: PointerEvent<HTMLElement>) => void;
	readonly onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
};

/** Where the browser keeps the width: its storage is the origin's, every plugin's, so the key is the plugin's name. */
const KEY = terminalsPlugin.id("list-width");

/** How far an arrow key moves the border (px). */
const KEY_STEP = 16;

/** The list's width and how its splitter changes it; `list` is the list's element, measured when a drag starts. */
export function useListWidth(list: { readonly current: HTMLElement | null }): ListWidth {
	const [width, setWidth] = useState<number | undefined>(readWidth);
	const [measured, setMeasured] = useState(0);
	// The splitter says the width laid out: the default's, or one the stylesheet clamped (also when the pane resizes).
	useLayoutEffect(() => {
		const element = list.current;
		if (element === null) return;
		const measure = () => setMeasured(Math.round(element.getBoundingClientRect().width));
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		return () => observer.disconnect();
	}, [list]);
	const keep = (next: number) => {
		setWidth(next);
		try {
			storage()?.setItem(KEY, String(next));
		} catch {
			// A full storage (or one refusing writes): the width stays for this page only.
		}
	};
	return {
		width,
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
			const move = (moved: globalThis.PointerEvent) => setWidth(Math.max(0, start - (moved.clientX - from)));
			const end = (ended: globalThis.PointerEvent) => {
				handle.removeEventListener("pointermove", move);
				handle.removeEventListener("pointerup", end);
				handle.removeEventListener("pointercancel", end);
				keep(Math.max(0, start - (ended.clientX - from)));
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

/** The width kept in this browser, if any. */
function readWidth(): number | undefined {
	// The browser's storage is a trust boundary: anything may be there.
	const kept = Number(storage()?.getItem(KEY) ?? Number.NaN);
	return Number.isFinite(kept) && kept > 0 ? kept : undefined;
}

/** The page's storage, or `undefined` where the browser refuses it (a sandboxed frame). */
function storage(): Storage | undefined {
	try {
		return localStorage;
	} catch {
		return undefined;
	}
}
