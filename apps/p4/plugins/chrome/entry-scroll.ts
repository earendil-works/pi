// The main area at each history entry (frame.tsx): its scroll position, and the keyboard's scrolling. The frame's main
// area scrolls, not the document (frame.module.css: no scrollbar may run under an app's window controls), so the
// browser's own restoration, which keeps the document's position per entry, no longer applies; the frame keeps the main
// area's as the browser kept the document's. An entry is its Navigation API entry's `id`, new with a replace (its `key`
// stays), so a restore still waiting never carries over to another page put in its place; a replace keeping what draws
// the main area (the address but its piece: a view writing its route in place) hands the entry's position and its
// restore on. An entry's position is taken when the page leaves it (the `navigate` event, before the next page is
// drawn, but for a replace, whose entry is gone; `pagehide` for a reload or a closed tab; the frame's unmount for an
// apply of the chrome), if its page was drawn in the main area: a page still loading, or a whole-page view (no
// scroller), has no position of its own. The positions are kept in the tab's session storage (`entry-positions.ts`). A
// push or a replace leaves the main area where it is, as `pushState` left the document; after a whole-page view it
// starts at the top (the offset the main area kept from before would come back, where the document's was clamped).
// Arriving at an entry with a position (Back, Forward, a reload, the chrome applied anew) puts the main area there once
// the page drew it, and again as its content grows (a list's rows, a hold's answer coming after the page drew, an
// element placed further, an image loaded) or shrinks, until the position is reached, the content has not grown for a
// while (`restore.ts`'s `QUIET_MS`, our stand-in for the browser's load event: the main area then stays where the
// content allows), the person acts on the main area, something else scrolls it (a view's own scroll, which is then the
// entry's position), or the page moves on; an entry left before that keeps the position it waited for. The browser's
// scroll anchoring is off meanwhile: it would move the main area as content comes above. At an arrival at a view in the
// main area with nothing focused, the main area takes the focus, so the keyboard's scrolling keys scroll it (the
// document, which they scrolled before, no longer does); where the page's document lacks the focus then (a host's
// control or a framing page has the keyboard), once it gets it, unless a press in the main area brought it. It is
// focusable only until another element takes the focus or the person presses in it (a press in a view's own pane then
// lets the keys scroll that pane). The scrollers inside the main area (a view's own panes) are kept and put back with
// the main area's position, at the same moments (`scrollers.ts`). The page only reads its navigation here: the history
// owner (`page-history.ts`) moves it.

import { type RefObject, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { EntryPositions, tabStorage } from "./entry-positions.ts";
import { REACHED, restore, type Waiting } from "./restore.ts";
import { Scrollers, scrollerRecord } from "./scrollers.ts";

/** What the main area shows: the page loading, a view in it (a scroller), or a whole-page view (no scroller). */
export type MainShows = "loading" | "main" | "page";

/** The entry the page is at, and how far its arrival got: its page loading, drawn, or a restore still waiting. */
type Arrival =
	| { readonly kind: "loading"; readonly entry: string }
	| { readonly kind: "drawn"; readonly entry: string }
	| { readonly kind: "restoring"; readonly entry: string; readonly restore: Waiting };

/**
 * Keeps `main`'s scroll position per history entry, and the scrollers' inside it (`scrollers.ts`), and puts them back
 * when the page arrives at an entry that has them, once the page is drawn (`shows`); gives the main area the focus at
 * an arrival with nothing focused.
 */
export function useEntryScroll(main: RefObject<HTMLElement | null>, shows: MainShows): void {
	const entry = useSyncExternalStore(subscribe, currentId);
	const [positions] = useState(() => new EntryPositions(tabStorage()));
	const [kept] = useState(() => scrollerRecord(tabStorage()));
	// The scrollers inside the main area: set by the first layout effect below, which the arrival's follows.
	const scrollers = useRef<Scrollers | undefined>(undefined);
	const arrival = useRef<Arrival | undefined>(undefined);
	// Whether the main area last showed a whole-page view: its offset from before is kept, out of use, until set again.
	const clipped = useRef(false);
	// Whether the main area takes the focus once the page's document gets it: an arrival's, the document lacking it then.
	const owed = useRef(false);
	// Whether the body holds the focus, focused by a script that made it focusable: the active element also where nothing
	// is focused, it says neither by itself, nor by `:focus` at the window's focus event (the browser gives the element
	// that has the focus its own focus events, and `:focus`, only after the window's: measured in Chrome).
	const bodyHeld = useRef(false);
	// The entry the focus was decided at in this arrival: once per arrival at an entry drawn in the main area, also the
	// entry a replace handed the arrival on to.
	const decided = useRef<string | undefined>(undefined);
	// A layout effect, so the unmount takes the position before the main area leaves the document (it reads 0 then), and
	// before the frame mounted in its place (an apply of the chrome) reads it.
	useLayoutEffect(() => {
		// Set: the frame always renders the main area, and effects run after the commit that attached it.
		const element = main.current!;
		const inside = new Scrollers(element);
		scrollers.current = inside;
		const leave = () => {
			// A view that scrolled the main area while a restore waited has the position: the restore gives way first.
			if (arrival.current?.kind === "restoring") arrival.current.restore.yielded();
			const at = arrival.current;
			// Not when the current entry moved on before the frame drew it (two steps in one task): the main area's
			// position is no entry's the frame knows. A page still loading drew none of its scrollers.
			if (at === undefined || at.kind === "loading" || at.entry !== currentId()) return;
			kept.set(at.entry, inside.take());
			if (at.kind !== "drawn" || clipped.current) return;
			positions.set(at.entry, [element.scrollTop, element.scrollLeft]);
		};
		// Not for a replace: the entry replaced is gone, and its position would only push out reachable entries' (a
		// view's route replaced at each pick).
		const stepping = (event: NavigateEvent) => {
			if (event.navigationType !== "replace") leave();
		};
		// A replace keeping what draws the main area (the address but its piece: a view writing its route in place, as
		// one may on mount) hands the entry's position and its arrival (a restore
		// waiting goes on) to the new entry at once, before a step in the same task can leave it, also before the frame
		// drew the replaced entry (a view writing its piece from a layout effect); a replace putting another target, app
		// or view in place hands nothing on.
		const replaced = (event: NavigationCurrentEntryChangeEvent) => {
			const now = navigation.currentEntry;
			if (event.navigationType !== "replace" || now === null) return;
			if (!sameDrawing(event.from.url, now.url)) return;
			positions.move(event.from.id, now.id);
			kept.move(event.from.id, now.id);
			const at = arrival.current;
			if (at?.entry === event.from.id) arrival.current = { ...at, entry: now.id };
		};
		// The window's focus back: the main area's focus owed is taken.
		const handed = () => {
			if (!owed.current) return;
			owed.current = false;
			if (!focusHeld(bodyHeld.current)) takeFocus(element);
		};
		// Another element took the focus (also one focused with the window away: it gets its focus events once the
		// window is back): the main area is focusable no more. Only then: the main area that lost the focus to nothing (the
		// window away, a host that made the document inert, the Windows app's cover, which gives it back) stays so. Heard
		// in the capture phase: before a view's own handlers, which may stop it or take the control away.
		const focused = (event: FocusEvent) => {
			bodyHeld.current = event.target === document.body;
			if (event.target !== element) element.removeAttribute("tabindex");
		};
		// The body's focus gone, not with the window (it gets it back with the window).
		const blurred = (event: FocusEvent) => {
			if (event.target === document.body && document.hasFocus()) bodyHeld.current = false;
		};
		// The window's focus gone, the document keeping it: a frame inside the page took the focus, which gets no focus
		// event here. The window going away leaves the document without it.
		const framed = () => {
			if (document.hasFocus()) element.removeAttribute("tabindex");
		};
		// A press in the main area: it is focusable no more, so the press focuses what it would without the chrome, and
		// the keyboard's scrolling keys scroll the pressed node's scroller (a view's own pane), not the main area; a focus
		// owed is given up with it (the press brought the window's focus back to a framed page). Heard in the capture
		// phase, before the browser moves the focus.
		const pressed = () => {
			owed.current = false;
			element.removeAttribute("tabindex");
		};
		navigation.addEventListener("navigate", stepping);
		navigation.addEventListener("currententrychange", replaced);
		addEventListener("pagehide", leave);
		addEventListener("focus", handed);
		addEventListener("blur", framed);
		document.addEventListener("focus", focused, { capture: true });
		document.addEventListener("blur", blurred, { capture: true });
		element.addEventListener("pointerdown", pressed, { capture: true });
		return () => {
			leave();
			navigation.removeEventListener("navigate", stepping);
			navigation.removeEventListener("currententrychange", replaced);
			removeEventListener("pagehide", leave);
			removeEventListener("focus", handed);
			removeEventListener("blur", framed);
			document.removeEventListener("focus", focused, { capture: true });
			document.removeEventListener("blur", blurred, { capture: true });
			element.removeEventListener("pointerdown", pressed, { capture: true });
			if (arrival.current?.kind === "restoring") arrival.current.restore.stop();
			inside.close();
		};
	}, [main, positions, kept]);
	// A layout effect: the entry's page is drawn, not yet painted. Not while it loads: the main area's position set then
	// would be clamped to the loading page's height. A known limit: a page going back to loading on the same entry is
	// clamped so and not put back when its view draws again (the arrival is drawn already); no action was found that
	// does it.
	useLayoutEffect(() => {
		const element = main.current!;
		const before = arrival.current;
		if (before?.entry !== entry) {
			if (before?.kind === "restoring") before.restore.stop();
			scrollers.current!.stop();
			arrival.current = { kind: "loading", entry };
			owed.current = false;
			decided.current = undefined;
		}
		const at = arrival.current!;
		if (shows === "loading") return;
		const fromWhole = clipped.current;
		clipped.current = shows === "page";
		if (at.kind === "loading") {
			scrollers.current!.restore(kept.get(entry) ?? []);
			const position = shows === "main" ? positions.get(entry) : undefined;
			if (position === undefined && fromWhole) element.scrollTo({ top: 0, left: 0, behavior: "instant" });
			const restored =
				position === undefined
					? REACHED
					: restore(
							element,
							() => ({ position, final: true }),
							() => {
								// Its entry now, also after a replace that handed it on.
								const now = arrival.current;
								if (now?.kind === "restoring" && now.restore === restored)
									arrival.current = { kind: "drawn", entry: now.entry };
							},
						);
			arrival.current =
				restored.kind === "waiting" ? { kind: "restoring", entry, restore: restored } : { kind: "drawn", entry };
		}
		// Also at an entry a replace handed the arrival on to: the control that had the focus may be gone with it.
		if (shows !== "main" || decided.current === entry) return;
		decided.current = entry;
		if (!document.hasFocus()) owed.current = true;
		else if (!focusHeld(bodyHeld.current)) takeFocus(element);
	}, [main, entry, shows, positions, kept]);
}

/**
 * Whether two addresses have the main area drawn the same way: the same address but its piece (`route.ts`: everything
 * after a `-` segment is the piece of what draws the main area), its query the same (`?app=`, `?view=`). A null or
 * malformed address (an opaque origin's) has none.
 */
function sameDrawing(from: string | null, to: string | null): boolean {
	if (from === null || to === null) return false;
	const [a, b] = [new URL(from), new URL(to)];
	if (a.search !== b.search && !sameQuery(a.searchParams, b.searchParams)) return false;
	const [before, after] = [drawingPath(a.pathname), drawingPath(b.pathname)];
	if (before === undefined || after === undefined) return false;
	return before.length === after.length && before.every((segment, at) => segment === after[at]);
}

/**
 * Whether two queries say the same, decoded: a link may encode what the address written in place spells out (a name's
 * `.` as `%2E`).
 */
function sameQuery(a: URLSearchParams, b: URLSearchParams): boolean {
	const [before, after] = [[...a], [...b]];
	return (
		before.length === after.length &&
		before.every(([name, value], at) => name === after[at]![0] && value === after[at]![1])
	);
}

/** A path's segments up to its piece, decoded as `route.ts` reads them (none for a malformed one). */
function drawingPath(pathname: string): readonly string[] | undefined {
	let segments: string[];
	try {
		segments = pathname
			.split("/")
			.filter((segment) => segment !== "")
			.map(decodeURIComponent);
	} catch {
		return undefined;
	}
	const piece = segments.indexOf("-");
	return piece === -1 ? segments : segments.slice(0, piece);
}

/**
 * Subscribes `changed` to the current entry's changes: the Navigation API's, and `popstate` too, which alone tells a
 * traversal where the browser withholds the entry change (WebKit's Back in a cross-origin frame); a traversal between
 * entries of one address (off a sheet's entry, a jump to an earlier one, a redirect onto the entry below) renders the
 * frame no other way.
 */
function subscribe(changed: () => void): () => void {
	navigation.addEventListener("currententrychange", changed);
	window.addEventListener("popstate", changed);
	return () => {
		navigation.removeEventListener("currententrychange", changed);
		window.removeEventListener("popstate", changed);
	};
}

/** The current entry's id (`""` before the page has one: an opaque origin). */
function currentId(): string {
	return navigation.currentEntry?.id ?? "";
}

/**
 * Whether an element holds the focus: one but the body, or the body where `bodyHeld` (a script focused it); the body is
 * the active element also where nothing is focused.
 */
function focusHeld(bodyHeld: boolean): boolean {
	const focused = document.activeElement;
	return focused !== null && (focused !== document.body || bodyHeld);
}

/**
 * Focuses `element` (where nothing holds the focus: `focusHeld`), so the keyboard's scrolling keys go to it. Focusable
 * only until another element takes the focus or the person presses in it (`useEntryScroll`'s `focused`, `framed`
 * and `pressed`).
 */
function takeFocus(element: HTMLElement): void {
	element.tabIndex = -1;
	element.focus({ preventScroll: true });
}
