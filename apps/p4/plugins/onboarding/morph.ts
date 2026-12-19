// The tour's morph: a change of the page run as a view transition (the browser's own: what carries the same
// `view-transition-name` before and after glides from its old place to its new one, the rest cross-fades), as the
// reference's step changes and thing placings do. A step change (`step`, Next, Back, a link: what a person does) is
// quick; a placing (`place`, the page's own beat) takes its time. While one runs the root names it
// (`data-tour-morph`, frame.module.css). The page keeps taking presses under it: while a transition runs the browser
// draws the page as its pictures and hands a press to the root alone, so a press there ends the transition at its end
// and goes on to what is under it (`forwardPresses`). With reduced motion, or in a browser without view transitions, the
// change is made plainly.

import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { reducedMotion } from "./motion.ts";

/** What a morph is: a step change, or a thing's placing. */
export type MorphKind = "step" | "place";

/** The transition running now, if any (a later one skips it). */
let running: ViewTransition | undefined;

/** Runs `change` (React state setters) as a view transition of `kind`, or plainly where there is none or motion is reduced. */
export function morph(change: () => void, kind: MorphKind): void {
	if (document.startViewTransition === undefined || reducedMotion()) {
		change();
		return;
	}
	const root = document.documentElement;
	// The transition captures the page as it is, then calls back: the change must be in the page before it returns.
	const transition = document.startViewTransition(() => {
		root.dataset.tourMorph = kind;
		flushSync(change);
	});
	running = transition;
	// A transition skipped (a later one started, the page hidden) rejects `ready`: nothing failed, the change is in.
	transition.ready.catch(() => undefined);
	const forwarding = forwardPresses(transition);
	void transition.finished.finally(() => {
		forwarding.abort();
		if (running !== transition) return;
		running = undefined;
		delete root.dataset.tourMorph;
	});
}

/**
 * While `transition` runs, a press on the root (where the browser hands every press then) skips it, and the press's
 * click goes to the element under it, the page drawn again: Next pressed while the last change still glides takes.
 * Aborting the result stops listening for presses (a click of a press already taken still goes on).
 */
function forwardPresses(transition: ViewTransition): AbortController {
	const root = document.documentElement;
	const listening = new AbortController();
	addEventListener(
		"pointerdown",
		(event) => {
			if (event.target !== root) return;
			transition.skipTransition();
			addEventListener("click", forwardClick, { capture: true, once: true });
		},
		{ capture: true, signal: listening.signal },
	);
	return listening;
}

/** A click the root took while a transition ran, sent on to the element under it now that the page is drawn again. */
function forwardClick(event: MouseEvent): void {
	if (event.target !== document.documentElement) return;
	const under = document.elementFromPoint(event.clientX, event.clientY);
	if (!(under instanceof HTMLElement) || under === document.documentElement) return;
	event.stopPropagation();
	under.click();
}

/**
 * `value` as the page shows it: the last one shown until a different one arrives (compared by identity), which is then
 * shown by a step `morph`. The page drawn from it changes in one transition, whatever brought the new value (Next, Back,
 * a link).
 */
export function useMorphed<T>(value: T): T {
	const [shown, setShown] = useState(value);
	useEffect(() => {
		if (shown !== value) morph(() => setShown(value), "step");
	}, [value, shown]);
	return shown;
}
