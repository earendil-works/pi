// A plugin's entry card changing height (a request answered drops its form) or arriving while the reader watches (the
// answer's reply) grows or shrinks to its new height instead of jumping. The card stretches to the animated height,
// so its border moves with it, and what lies beyond is clipped. The list sees each frame's height as a resize and
// keeps the reader's place as it does for any row. Short and ease-out (the movement token, 0 under reduced motion: no
// motion then): the reader watches it once after their own action. A change while it runs goes on from the height on
// screen.

import { type RefObject, useLayoutEffect } from "react";
import { tokenMs } from "../list/glide.ts";

/** Movement's 200 ms token, 0 under reduced motion, and the ease-out curve. */
const DURATION = "--semantic-transition-movement-indicator-duration";
const EASING = "--primitive-cubic-bezier-ease-out";

/** Animates `ref`'s height changes while `drawn`, and its arrival from no height when `entering`. */
export function useEntryMotion(ref: RefObject<HTMLElement | null>, entering: boolean, drawn: boolean): void {
	useLayoutEffect(() => {
		const element = ref.current;
		if (
			!drawn ||
			element === null ||
			typeof element.animate !== "function" ||
			typeof MutationObserver === "undefined" ||
			typeof ResizeObserver === "undefined"
		)
			return;
		const duration = tokenMs(element, DURATION);
		if (duration === 0) return;
		const easing = getComputedStyle(element).getPropertyValue(EASING).trim() || "ease-out";
		let running: Animation | undefined;
		// The height before the last change: the resize observer keeps it while nothing runs (a resize is no change).
		let last = element.getBoundingClientRect().height;
		const animate = (from: number, fade: boolean) => {
			running?.cancel();
			const to = element.getBoundingClientRect().height;
			if (Math.abs(to - from) < 1) {
				running = undefined;
				last = to;
				return;
			}
			element.style.display = "grid";
			element.style.gridTemplateColumns = "minmax(0, 1fr)";
			element.style.overflow = "clip";
			const animation = element.animate(
				fade
					? [
							{ blockSize: `${from}px`, opacity: 0 },
							{ blockSize: `${to}px`, opacity: 1 },
						]
					: [{ blockSize: `${from}px` }, { blockSize: `${to}px` }],
				{ duration, easing },
			);
			running = animation;
			animation.onfinish = () => {
				if (running !== animation) return;
				running = undefined;
				element.style.display = "";
				element.style.gridTemplateColumns = "";
				element.style.overflow = "";
				last = element.getBoundingClientRect().height;
			};
		};
		// A change of the card's content: before layout is painted, so it starts from the height on screen.
		const mutations = new MutationObserver((records) => {
			// Not its own style, set for the motion.
			if (records.every(({ target }) => target === element)) return;
			const from = running === undefined ? last : element.getBoundingClientRect().height;
			animate(from, false);
		});
		mutations.observe(element, { subtree: true, childList: true, characterData: true, attributes: true });
		const resizes = new ResizeObserver(() => {
			if (running === undefined) last = element.getBoundingClientRect().height;
		});
		resizes.observe(element);
		let cancelled = false;
		// Once the list measured the row at its full height (in the commit that drew it): its estimates learn that.
		if (entering)
			queueMicrotask(() => {
				if (!cancelled) animate(0, true);
			});
		return () => {
			cancelled = true;
			mutations.disconnect();
			resizes.disconnect();
			running?.cancel();
		};
	}, [ref, entering, drawn]);
}
