// Whether an on-screen keyboard takes room from the page: the visual viewport shorter than the tallest one seen at its
// width, and still up as the phone is turned until it grows again. A focused field alone says nothing: Android's Back
// and the keyboard's own close button put the keyboard down and leave the focus in the field.

import { useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";

/**
 * How much shorter the viewport must get to count as a keyboard: more than a browser's address bar coming and going
 * (about 60 px), less than any phone's keyboard (about 250 px and more).
 */
const KEYBOARD_MIN = 150;

/** Whether a keyboard takes room from the page, on a touch screen (`touch`); always `false` elsewhere. */
export function useKeyboardUp(touch: boolean): boolean {
	const narrow = useNarrowViewport();
	const [up, setUp] = useState(false);
	useEffect(() => {
		const viewport = window.visualViewport;
		// Older WebViews and jsdom lack visualViewport: undefined, not the DOM types' null.
		if (!touch || !viewport) return;
		const room = new KeyboardRoom(narrow ? "phone" : "desktop");
		// In screen pixels: a pinch zoom shrinks the visual viewport's CSS size, not the room it takes.
		const measure = () =>
			setUp(room.keyboardUp(Math.round(viewport.width * viewport.scale), viewport.height * viewport.scale));
		measure();
		viewport.addEventListener("resize", measure);
		return () => {
			viewport.removeEventListener("resize", measure);
			setUp(false);
		};
	}, [touch, narrow]);
	return up;
}

/** Whether the viewport's sizes, told one after another, say a keyboard is up. */
export class KeyboardRoom {
	/** The tallest height seen at each width: a turn of the phone is another width, back to it the same one. */
	readonly #tallest = new Map<number, number>();
	/** The lowest height since a turn with the keyboard up to a width never seen: its tallest, plus a keyboard. */
	#turned: number | undefined;
	#width = 0;
	#up = false;
	readonly #form: "phone" | "desktop";

	constructor(form: "phone" | "desktop") {
		this.#form = form;
	}

	/** Takes the viewport's size now; whether a keyboard takes room from it. */
	keyboardUp(width: number, height: number): boolean {
		if (width !== this.#width) {
			// Resizing a desktop window isn't a turn. Its first height at the new width is the new baseline.
			if (this.#form === "desktop") {
				this.#tallest.clear();
				this.#up = false;
			}
			// Turned while the keyboard is up, the first height there is with it, not the page's whole.
			this.#turned = this.#up && !this.#tallest.has(width) ? height : undefined;
			this.#width = width;
		}
		if (this.#turned !== undefined) {
			this.#turned = Math.min(this.#turned, height);
			if (height <= this.#turned + KEYBOARD_MIN) return true;
			this.#turned = undefined;
		}
		const tallest = Math.max(this.#tallest.get(width) ?? 0, height);
		this.#tallest.set(width, tallest);
		this.#up = height < tallest - KEYBOARD_MIN;
		return this.#up;
	}
}
