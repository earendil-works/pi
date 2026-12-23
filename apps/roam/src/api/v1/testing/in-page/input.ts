// Real input for a component test's page: DevTools' input events of its mouse, and of its keyboard (`keyboard.ts`).

import type { Browser } from "../browser.ts";
import { typeKeys, typeText } from "./keyboard.ts";

export type Point = { readonly x: number; readonly y: number };
export type MouseButton = "left" | "middle" | "right";
export type MouseEventType = "mouseMoved" | "mousePressed" | "mouseReleased";

/** The buttons as the browser counts those held. */
const BUTTONS = { none: 0, left: 1, right: 2, middle: 4 } as const;

export function input(browser: Browser) {
	return {
		/**
		 * One event of the mouse at a point: a move with `button` pressed or none, a press or a release of it, a double
		 * click's second with `count` 2.
		 */
		mouse: async (
			type: MouseEventType,
			{ x, y }: Point,
			button: MouseButton | "none",
			count: number,
		): Promise<void> => {
			await browser.call("Input.dispatchMouseEvent", {
				type,
				x,
				y,
				button,
				buttons: type === "mouseReleased" ? 0 : BUTTONS[button],
				clickCount: type === "mouseMoved" ? 0 : count,
			});
		},
		/** Turns the wheel at a point: down, or to the right, for positive pixels. */
		wheel: async ({ x, y }: Point, deltaX: number, deltaY: number): Promise<void> => {
			await browser.call("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX, deltaY });
		},
		text: (text: string): Promise<void> => typeText(browser, text),
		keys: (keys: string): Promise<void> => typeKeys(browser, keys),
	};
}
