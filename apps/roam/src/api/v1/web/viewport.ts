// The one rule for whether the page takes its phone form (target §18). A media query answers before a component's first
// render, so nothing is drawn by a guess. Components read `useNarrowViewport`. Stylesheets use the root's `data-phone`,
// which `markPhoneForm` sets from the same query:
//
//   :where(:root[data-phone]) { .row { … } }         the phone's form
//   :where(:root:not([data-phone])) { .row { … } }   the desktop's
//
// `:where` adds no specificity. `test/viewport.test.ts` refuses a stylesheet that asks for the width itself.

import { useSyncExternalStore } from "react";

/**
 * A viewport below 48rem, or a phone however it is held: worked by touch, its screen's shorter side below 600px (iPhones
 * have up to 440, iPads from 744; Android calls a screen a tablet's from 600). The screen, not the viewport: its size
 * stays as the on-screen keyboard shrinks the page and as a window on a tablet is made smaller. Either side is asked, as
 * iOS gives `device-width` as held upright always, Android as held now. The pointer keeps a zoomed desktop's screen out.
 */
const PHONE = "(width < 48rem) or ((pointer: coarse) and ((device-width < 600px) or (device-height < 600px)))";

/** Whether the page takes its phone form now, following it as the window or the screen changes. */
export function useNarrowViewport(): boolean {
	return useSyncExternalStore(subscribe, isNarrow);
}

/**
 * Marks the document's root `data-phone` while the page takes its phone form, for its stylesheets. Called once as the
 * page starts, before anything renders: its listener is the query's first, so styles and components change in one frame.
 */
export function markPhoneForm(): void {
	const list = phoneQuery();
	const mark = () => document.documentElement.toggleAttribute("data-phone", list.matches);
	list.addEventListener("change", mark);
	mark();
}

/** Whether the page takes its phone form now. */
function isNarrow(): boolean {
	return phoneQuery().matches;
}

/** Subscribes `changed` to the form's changes. */
function subscribe(changed: () => void): () => void {
	const list = phoneQuery();
	list.addEventListener("change", changed);
	return () => list.removeEventListener("change", changed);
}

/**
 * The page's one query for its form, made on first use (never at import: `/v1/web` is imported in Node too), so a render
 * reads it without making another and every subscriber listens on the same one.
 */
let query: MediaQueryList | undefined;

/** The page's query, made at its first use. */
function phoneQuery(): MediaQueryList {
	query ??= matchMedia(PHONE);
	return query;
}
