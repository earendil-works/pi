// What the device is, as the composer needs to know it: a phone's width, a screen worked by touch alone.
import { createContext, type RefObject, use, useLayoutEffect, useState, useSyncExternalStore } from "react";

/** A media query as a store for `useSyncExternalStore`: one subscription function per query, made once. */
function mediaQuery(query: string) {
	return {
		subscribe: (changed: () => void) => {
			const list = matchMedia(query);
			list.addEventListener("change", changed);
			return () => list.removeEventListener("change", changed);
		},
		matches: () => matchMedia(query).matches,
	};
}

/** A phone's width: the fallback where no conversation view says how wide it is (`NarrowView`). */
const NARROW = mediaQuery("(max-width: 40rem)");

/** How wide a conversation's view is at most (rem) to be narrow: a phone's, or a small view beside others. */
const NARROW_REM = 40;

/**
 * Whether the conversation's view around (the `.chat` element: transcript and composer) is narrow, as `useNarrowView`
 * measured it; `undefined` outside one.
 */
export const NarrowView = createContext<boolean | undefined>(undefined);

/**
 * Whether `element` (a conversation's view) is narrow: no wider than 40rem, whatever the window's width. A view as
 * narrow as a phone's lays out as on a phone (the composer's frame on the column's edges), also beside other views.
 */
export function useNarrowView(element: RefObject<HTMLElement | null>): boolean {
	const [narrow, setNarrow] = useState(() => NARROW.matches());
	useLayoutEffect(() => {
		const target = element.current;
		if (!target) return;
		const measure = (): void => {
			const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
			setNarrow(target.getBoundingClientRect().width <= NARROW_REM * rem);
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(target);
		return () => observer.disconnect();
	}, [element]);
	return narrow;
}
/** A device worked by touch alone (a phone, a tablet without a pointer): its keyboard is the screen's. */
const TOUCH_ONLY = mediaQuery("(hover: none) and (pointer: coarse)");

/** Whether the conversation's view is narrow (`NarrowView`), else whether the window is a phone's. */
export function useNarrow(): boolean {
	const view = use(NarrowView);
	const window = useSyncExternalStore(NARROW.subscribe, NARROW.matches);
	return view ?? window;
}

export const useTouchOnly = (): boolean => useSyncExternalStore(TOUCH_ONLY.subscribe, TOUCH_ONLY.matches);
