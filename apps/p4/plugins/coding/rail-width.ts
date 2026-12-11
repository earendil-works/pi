// The width of the desktop's sidebar as the person drags its border (or steps it with the arrow keys), kept per browser
// in its storage; none kept: the sidebar's own default (its stylesheet's). The border is a splitter, as the Terminals
// pane's list has (`plugins/terminals/list-width.ts`).

import { type KeyboardEvent, type PointerEvent, useLayoutEffect, useState } from "react";
import { codingPlugin } from "./plugin.ts";

/**
 * The sidebar's width (px; `undefined`: the default), what it measures now (px, for the splitter's value: the
 * default's once laid out), and the splitter's handlers.
 */
export type RailWidth = {
	readonly width: number | undefined;
	readonly measured: number;
	readonly onPointerDown: (event: PointerEvent<HTMLElement>) => void;
	readonly onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
};

/** Where the browser keeps the width: its storage is the origin's, every plugin's, so the key is the plugin's name. */
const KEY = codingPlugin.id("rail-width");

/** How far an arrow key moves the border (px). */
const KEY_STEP = 16;

/** The sidebar's width and how its splitter changes it; `sidebar` is its element, measured when a drag starts. */
export function useRailWidth(sidebar: { readonly current: HTMLElement | null }): RailWidth {
	const [width, setWidth] = useState<number | undefined>(readWidth);
	const [measured, setMeasured] = useState(0);
	// The splitter says the width laid out: the default's, or one the stylesheet clamped.
	useLayoutEffect(() => {
		const element = sidebar.current;
		if (element !== null) setMeasured(Math.round(element.getBoundingClientRect().width));
	});
	const keep = (next: number) => {
		setWidth(next);
		storage()?.setItem(KEY, String(next));
	};
	return {
		width,
		measured,
		onPointerDown: (event) => {
			const element = sidebar.current;
			if (event.button !== 0 || element === null) return;
			event.preventDefault();
			const handle = event.currentTarget;
			handle.setPointerCapture(event.pointerId);
			const from = event.clientX;
			const start = element.getBoundingClientRect().width;
			// The sidebar is at the app's start: a drag towards the end widens it.
			const move = (moved: globalThis.PointerEvent) => setWidth(Math.max(0, start + (moved.clientX - from)));
			const end = (ended: globalThis.PointerEvent) => {
				handle.removeEventListener("pointermove", move);
				handle.removeEventListener("pointerup", end);
				handle.removeEventListener("pointercancel", end);
				keep(Math.max(0, start + (ended.clientX - from)));
			};
			handle.addEventListener("pointermove", move);
			handle.addEventListener("pointerup", end);
			handle.addEventListener("pointercancel", end);
		},
		onKeyDown: (event) => {
			const step = { ArrowLeft: -KEY_STEP, ArrowRight: KEY_STEP }[event.key];
			const element = sidebar.current;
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
