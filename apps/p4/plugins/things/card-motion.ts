// A request card that changes height (answered, its form goes) shrinks or grows to it in place instead of jumping: its
// top stays, its bottom edge moves, and what is below follows it. The motion starts in the commit that changed the card
// (a layout effect, before the transcript's list measures its rows in the same commit), and the card's new height is
// read from its body, laid out at its own height, so no layout ever shows the card at a height it doesn't paint (the
// list would follow that one, and the rows would jump). Short and ease-out (the 200 ms movement token, 0 under reduced
// motion: no motion then). A change while it runs goes on from the height on screen.

import { type RefObject, useLayoutEffect, useRef } from "react";

const DURATION = "--semantic-transition-movement-indicator-duration";
const EASING = "--primitive-cubic-bezier-ease-out";

/** Animates `card`'s height to what `body` (its only content) needs whenever a render changes it. */
export function useHeightMotion(card: RefObject<HTMLElement | null>, body: RefObject<HTMLElement | null>): void {
	const motion = useRef<{ target: number | undefined; running: Animation | undefined }>({
		target: undefined,
		running: undefined,
	});
	// Every render: the card's content may have changed its height.
	useLayoutEffect(() => {
		const element = card.current;
		const s = motion.current;
		if (element === null || body.current === null || typeof element.animate !== "function") return;
		const to = needed(element, body.current);
		const before = s.target;
		s.target = to;
		if (before === undefined || Math.abs(to - before) < 1) return;
		// Its height on screen: the running motion's, else the one it had before this render.
		const from = s.running === undefined ? before : element.getBoundingClientRect().height;
		const style = getComputedStyle(element);
		const duration = milliseconds(style.getPropertyValue(DURATION));
		s.running?.cancel();
		s.running = undefined;
		if (duration === 0 || Math.abs(to - from) < 1) return;
		const animation = element.animate(
			[
				{ blockSize: `${from}px`, overflow: "clip" },
				{ blockSize: `${to}px`, overflow: "clip" },
			],
			{ duration, easing: style.getPropertyValue(EASING).trim() || "ease-out" },
		);
		s.running = animation;
		animation.onfinish = () => {
			if (s.running === animation) s.running = undefined;
		};
	});
	// A resize (the column's width) changes the height without a render: the next change starts from it.
	useLayoutEffect(() => {
		const element = card.current;
		const inner = body.current;
		if (element === null || inner === null || typeof ResizeObserver === "undefined") return;
		const s = motion.current;
		const observer = new ResizeObserver(() => {
			if (s.running === undefined) s.target = needed(element, inner);
		});
		observer.observe(inner);
		return () => {
			observer.disconnect();
			s.running?.cancel();
		};
	}, [card, body]);
}

/** The card's height around its body: the body's own, with the card's padding and border. */
function needed(card: HTMLElement, body: HTMLElement): number {
	const style = getComputedStyle(card);
	const edges = ["paddingTop", "paddingBottom", "borderTopWidth", "borderBottomWidth"] as const;
	return body.getBoundingClientRect().height + edges.reduce((sum, edge) => sum + Number.parseFloat(style[edge]), 0);
}

/** A duration token's value (`200ms`, `0.2s`) in milliseconds, 0 where it isn't set. */
function milliseconds(value: string): number {
	const amount = Number.parseFloat(value);
	if (Number.isNaN(amount)) return 0;
	return value.trim().endsWith("ms") ? amount : amount * 1000;
}
