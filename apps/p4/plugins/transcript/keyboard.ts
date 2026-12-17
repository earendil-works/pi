// Whether an on-screen keyboard takes room from the page: the visual viewport shorter than the tallest one seen at its
// width. A focused field alone says nothing: Android's Back and the keyboard's own close button put the keyboard down
// and leave the focus in the field, so the composer's footer, hidden while the keyboard is up, stayed hidden.

import { useEffect, useState } from "react";

/**
 * How much shorter the viewport must get to count as a keyboard: more than a browser's address bar coming and going
 * (about 60 px), less than any phone's keyboard (about 250 px and more).
 */
const KEYBOARD_MIN = 150;

/** Whether a keyboard takes room from the page, on a touch screen (`touch`); always `false` elsewhere. */
export function useKeyboardUp(touch: boolean): boolean {
	const [up, setUp] = useState(false);
	useEffect(() => {
		const viewport = window.visualViewport;
		// Older WebViews and jsdom lack visualViewport: undefined, not the DOM types' null.
		if (!touch || !viewport) return;
		// The tallest height at this width: a turn of the phone is a new width, and its first height the new tallest.
		let width = 0;
		let tallest = 0;
		const measure = () => {
			// In screen pixels: a pinch zoom shrinks the visual viewport's CSS size, not the room it takes.
			const nowWidth = Math.round(viewport.width * viewport.scale);
			const height = viewport.height * viewport.scale;
			if (nowWidth !== width) {
				width = nowWidth;
				tallest = height;
			} else tallest = Math.max(tallest, height);
			setUp(height < tallest - KEYBOARD_MIN);
		};
		measure();
		viewport.addEventListener("resize", measure);
		return () => {
			viewport.removeEventListener("resize", measure);
			setUp(false);
		};
	}, [touch]);
	return up;
}
