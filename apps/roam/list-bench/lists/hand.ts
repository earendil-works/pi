// Whether a hand moves the page now: a move of the scroller without one is the browser's (WebKit takes the position down by itself as a block of
// the answer is exchanged), and no reason for the simple lists to stop following their end.

let last = Number.NEGATIVE_INFINITY;
let down = false;

const note = () => {
	last = performance.now();
};
const press = (held: boolean) => () => {
	down = held;
	note();
};
const passive = { passive: true, capture: true };
for (const type of ["wheel", "keydown", "touchmove"]) addEventListener(type, note, passive);
addEventListener("pointerdown", press(true), passive);
for (const type of ["pointerup", "pointercancel", "touchend"]) addEventListener(type, press(false), passive);

/** A wheel's, key's or finger's move, its glide for a second and a half after it. */
export const byHand = (): boolean => down || performance.now() - last < 1500;
