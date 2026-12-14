// The width of the desktop's sidebar as the person drags its border (or steps it with the arrow keys), kept per person
// on this device in a stored page slot (set once a drag ends, not at every move; a full storage keeps it for this page
// only, which the slot store handles); none kept: the sidebar's own default (its stylesheet's). The border is a
// splitter, as the Terminals pane's list has (`plugins/terminals/list-width.ts`).

import { nullable, num } from "@earendil-works/p4/v1";
import { usePageSlot } from "@earendil-works/p4/v1/web";
import { type KeyboardEvent, type PointerEvent, useLayoutEffect, useState } from "react";
import { codingWeb } from "./web-plugin.ts";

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

/** The width the person set (px; `null`: the default; 0 kept as 0, the stylesheet clamping it to its minimum). */
const Width = codingWeb.pageSlot<number | null>("rail-width", {
	initial: null,
	stored: { version: 1, schema: nullable(num()) },
});

/** How far an arrow key moves the border (px). */
const KEY_STEP = 16;

/** The sidebar's width and how its splitter changes it; `sidebar` is its element, measured when a drag starts. */
export function useRailWidth(sidebar: { readonly current: HTMLElement | null }): RailWidth {
	const [kept, keep] = usePageSlot(Width);
	// While a drag moves the border: its width, the slot set once it ends.
	const [dragged, setDragged] = useState<number | undefined>(undefined);
	const [measured, setMeasured] = useState(0);
	// The splitter says the width laid out: the default's, or one the stylesheet clamped.
	useLayoutEffect(() => {
		const element = sidebar.current;
		if (element !== null) setMeasured(Math.round(element.getBoundingClientRect().width));
	});
	return {
		width: dragged ?? kept ?? undefined,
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
			const move = (moved: globalThis.PointerEvent) => setDragged(Math.max(0, start + (moved.clientX - from)));
			const end = (ended: globalThis.PointerEvent) => {
				handle.removeEventListener("pointermove", move);
				handle.removeEventListener("pointerup", end);
				handle.removeEventListener("pointercancel", end);
				keep(Math.max(0, start + (ended.clientX - from)));
				setDragged(undefined);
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
