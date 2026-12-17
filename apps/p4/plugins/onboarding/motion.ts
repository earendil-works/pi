// The tour's motion: the timings it shares with Home's motion (Home's `M`: the same values, so the tour moves in time
// with Home's squares it draws), and whether the person asked for reduced motion.

/** A fade in place, and what motion becomes with reduced motion (Home's `M.fade`). */
export const FADE_MS = 160;

/** How long a card's "Signed in" stays before its mark leaves (Home's `M.signedHold`). */
export const SIGNED_HOLD_MS = 700;

/** How long a square's ring takes to settle (Home's `M.ringSettle`). */
export const RING_SETTLE_MS = 500;

/** Whether the person asked for reduced motion (read when a motion starts, so a change applies to the next one). */
export function reducedMotion(): boolean {
	return matchMedia("(prefers-reduced-motion: reduce)").matches;
}
