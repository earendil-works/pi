// The tour's morph: a change of the page run as a view transition (the browser's own: what carries the same
// `view-transition-name` before and after glides from its old place to its new one, the rest cross-fades), as the
// reference's step changes and thing placings do. With reduced motion, or in a browser without view transitions, the
// change is made plainly.

import { reducedMotion } from "@earendil-works/p4/v1/web/home";
import { useEffect, useState } from "react";
import { flushSync } from "react-dom";

/** Runs `change` (React state setters) as a view transition, or plainly where there is none or motion is reduced. */
export function morph(change: () => void): void {
	if (document.startViewTransition === undefined || reducedMotion()) {
		change();
		return;
	}
	// The transition captures the page as it is, then calls back: the change must be in the page before it returns.
	document.startViewTransition(() => flushSync(change));
}

/**
 * `value` as the page shows it: the last one shown until a different one arrives (compared by identity), which is then
 * shown by `morph`. The page drawn from it changes in one transition, whatever brought the new value (Next, Back, a
 * link).
 */
export function useMorphed<T>(value: T): T {
	const [shown, setShown] = useState(value);
	useEffect(() => {
		if (shown !== value) morph(() => setShown(value));
	}, [value, shown]);
	return shown;
}
