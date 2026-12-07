// A long press on an element (target §21: a phone's row actions open as a sheet on a long press, Super Admin's tree and
// the coding rail alike): `onLong` after half a second of a touch or pen held still; the click that ends it is
// swallowed, and so is the browser's own long-press menu. A mouse never long-presses (it has right click).

import { type PointerEvent, useEffect, useRef } from "react";

/** How long a press lasts before it counts, in ms. */
const LONG_PRESS_MS = 500;

/** The props a long-pressable element spreads (see the file's head). */
export function useLongPress(onLong: () => void) {
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const fired = useRef(false);
	const cancel = () => {
		clearTimeout(timer.current);
		timer.current = undefined;
	};
	// A press still held when the row goes fires nothing.
	useEffect(() => () => clearTimeout(timer.current), []);
	return {
		onPointerDown: (event: PointerEvent) => {
			if (event.pointerType === "mouse") return;
			fired.current = false;
			cancel();
			timer.current = setTimeout(() => {
				fired.current = true;
				onLong();
			}, LONG_PRESS_MS);
		},
		onPointerUp: cancel,
		onPointerCancel: cancel,
		onPointerLeave: cancel,
		onClickCapture: (event: { preventDefault(): void; stopPropagation(): void }) => {
			if (!fired.current) return;
			fired.current = false;
			event.preventDefault();
			event.stopPropagation();
		},
		onContextMenu: (event: { preventDefault(): void }) => event.preventDefault(),
	};
}
