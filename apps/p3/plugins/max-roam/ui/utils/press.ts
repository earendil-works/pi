// A press on a touch screen: the pressed control grows by the press travel (`--semantic-dimension-travel-press`, 2px)
// at each side, whatever its size, so a large field and a small button grow alike to the eye. CSS has no scale for a
// distance: it is worked out here from the control's measured width.

/** Where a press shows as growth: a touch screen, for a reader who has not asked for less motion. */
const GROWS = "(pointer: coarse) and (prefers-reduced-motion: no-preference)";

/** A CSS length as px: `px` as it is, `rem` by the root's font size. */
function pixels(length: string): number {
	const value = Number.parseFloat(length);
	if (Number.isNaN(value)) return 0;
	if (length.trim().endsWith("rem"))
		return value * (Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);
	return value;
}

/**
 * The scale at which `element`, `width` px wide as it is seen (its fill), grows by the press travel at each side;
 * `undefined` where a press does not show as growth.
 */
export function pressScale(element: Element, width: number): number | undefined {
	if (typeof matchMedia !== "function" || !matchMedia(GROWS).matches || width <= 0) return undefined;
	const travel = pixels(getComputedStyle(element).getPropertyValue("--semantic-dimension-travel-press"));
	return travel > 0 ? (width + 2 * travel) / width : undefined;
}
