// The width of a session's side pane on a desktop (target §20, "The session frame"): a fraction of the frame's body,
// the device's own (one record in `localStorage` under the coding plugin's name, `pi.coding.side-width`; not per
// person: a width belongs to the screen), read once when the app mounts and written once per change the person ends (a
// drag let go, an arrow key). The app holds it for its life (`useSideWidth`, called by the app, not by each frame), so
// where the browser refuses storage, or is full, the width still holds across the sessions the person moves between. A
// stored value is read back as the trust boundary it is: a number within the bounds, else the default.

import { useCallback, useState } from "react";
import { codingPlugin } from "./plugin.ts";

/** The pane's default share of the frame's body. */
export const SIDE_WIDTH = 0.4;

/** The narrowest share the pane takes. */
export const SIDE_MIN = 0.25;

/** The widest share the pane takes. */
export const SIDE_MAX = 0.7;

/** One arrow key's step. */
export const SIDE_STEP = 0.05;

/** The record's key in the device's storage: the plugin's own name (every plugin shares the origin's storage). */
export const SIDE_WIDTH_KEY = codingPlugin.id("side-width");

/** The part of the browser's `Storage` the width uses (a test hands it a fake). */
export type WidthStorage = Pick<Storage, "getItem" | "setItem">;

/** The side pane's width, and its change (kept, then stored). */
export type SideWidth = readonly [width: number, set: (width: number) => void];

/** The side pane's width on this device, and its change (kept, then stored): the app's, for its life. */
export function useSideWidth(): SideWidth {
	const [width, setWidth] = useState(() => readSideWidth(pageStorage()));
	const set = useCallback((next: number) => {
		const kept = clampSideWidth(next);
		setWidth(kept);
		writeSideWidth(pageStorage(), kept);
	}, []);
	return [width, set];
}

/** `width` within the bounds, rounded to a hundredth (the stored record and `aria-valuenow` stay short). */
export function clampSideWidth(width: number): number {
	return Math.round(Math.min(SIDE_MAX, Math.max(SIDE_MIN, width)) * 100) / 100;
}

/** The stored width, or the default where none is stored, the storage refuses, or the record is no width. */
export function readSideWidth(storage: WidthStorage | undefined): number {
	let raw: string | null | undefined;
	try {
		raw = storage?.getItem(SIDE_WIDTH_KEY);
	} catch {
		return SIDE_WIDTH;
	}
	// The device's storage is a trust boundary: anything may be there.
	const stored = raw === null || raw === undefined ? Number.NaN : Number(raw);
	return Number.isFinite(stored) && stored >= SIDE_MIN && stored <= SIDE_MAX ? stored : SIDE_WIDTH;
}

/** Stores `width`; a full or refusing storage keeps nothing (the app keeps the width for its life). */
export function writeSideWidth(storage: WidthStorage | undefined, width: number): void {
	try {
		storage?.setItem(SIDE_WIDTH_KEY, String(width));
	} catch {
		// Storage full or refused (a private window): the width stays the page's.
	}
}

/** The page's `localStorage`, or `undefined` where the browser refuses it (a sandboxed frame). */
function pageStorage(): WidthStorage | undefined {
	try {
		return localStorage;
	} catch {
		return undefined;
	}
}
