// The main area at each history entry: its scroll position, and the keyboard's scrolling.
// The main area scrolls, not the document (no scrollbar may run under an app's window controls), so the browser's own
// restoration doesn't apply; the frame keeps the main area's position per entry as the browser kept the document's.
//
// An entry is its Navigation API entry's `id`, new with a replace (its `key` stays), so a restore still waiting never
// carries over to another page put in its place. A position is taken when the page leaves the entry, only if its page
// was drawn in the main area: a page still loading, or a whole-page view, has no position of its own. After a
// whole-page view the main area starts at the top: the offset it kept from before would come back, where the
// document's was clamped.
//
// Arriving at an entry with a position, the main area is put there once the page drew it and again as its content
// grows or shrinks, until the position is reached, the content is quiet for a while (`QUIET_MS`, our stand-in for the
// browser's load event), the person acts on it, something else scrolls it, or the page moves on. The browser's scroll
// anchoring is off meanwhile: it would move the main area as content comes above.
//
// At an arrival with nothing focused, the main area takes the focus, so the scrolling keys scroll it (the document
// doesn't). It is focusable only until another element takes the focus or the person presses in it, so a press in a
// view's own pane lets the keys scroll that pane. The page only reads its navigation here: `page-history.ts` moves it.
//
// A move that only opens, closes or changes the modal route is no arrival: the page under the modal route is the one
// drawn, so its arrival goes on at the new entry, and the main area is neither put back nor given the focus. It is told
// by the screen (the entry's `roamEntry` key, `useScreenId`, which such a move keeps) and the page's part of the
// address, as the frame draws them, so a traversal told by `popstate` alone (WebKit in a cross-origin frame, the Radius
// shell's) is decided as one told by `currententrychange`; two visits of one page are two screens, each put back where
// it was.
//
// A sheet's entry shows the page of the one under it, which can scroll on behind it (a flick still gliding as a phone's
// drawer opens): leaving the page from either, also by a link in the drawer that takes the sheet's place, keeps where it
// is for both.
//
// An arrival waits until the frame drew the entry's page. WebKit draws the page after each listener of a Back, and this
// hook's own can come before the route's: the page left, still drawn then, would take the position, and the page drawn
// after it would get none.

import { currentAddress, useScreenId } from "@earendil-works/pi-roam/v1/web";
import { pageOf } from "@earendil-works/pi-roam/v1/web/kit";
import { type RefObject, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { EntryPositions, tabStorage } from "./entry-positions.ts";
import { REACHED, restore, type Waiting } from "./restore.ts";
import { Scrollers, scrollerRecord } from "./scrollers.ts";

/** What the main area shows: the page loading, a view in it (a scroller), or a whole-page view (no scroller). */
export type MainShows = "loading" | "main" | "page";

/** What the frame drew: the page's part of the address (`pageOf`) and the screen (`useScreenId`), as it rendered. */
export type FramePage = { readonly address: string; readonly screen: string };

/** Where the frame last drew: the entry's id, its screen (`useScreenId`) and its address in full. */
type Drawn = { readonly entry: string; readonly screen: string; readonly url: string };

/** The entry the page is at, and how far its arrival got: its page loading, drawn, or a restore still waiting. */
type Arrival =
	| { readonly kind: "loading"; readonly entry: string }
	| { readonly kind: "drawn"; readonly entry: string }
	| { readonly kind: "restoring"; readonly entry: string; readonly restore: Waiting };

/**
 * Keeps `main`'s scroll position per history entry, and the scrollers' inside it (`scrollers.ts`), and puts them back
 * when the page arrives at an entry that has them, once the page is drawn (`frame`, `shows`); gives the main area the
 * focus at an arrival with nothing focused. `leaving` gets the entry's leave for the main area's element to run as it goes (see
 * the first layout effect).
 */
export function useEntryScroll(
	main: RefObject<HTMLElement | null>,
	frame: FramePage,
	shows: MainShows,
	leaving: RefObject<(() => void) | undefined>,
): void {
	const entry = useSyncExternalStore(subscribe, currentId);
	const url = useSyncExternalStore(subscribe, currentUrl);
	const screen = useScreenId();
	// Whether the frame drew the page of the entry read here: it renders apart from this hook.
	const caughtUp = frame.screen === screen && frame.address === pageOf(currentAddress());
	// Where the frame drew last: an entry after it of the same screen and page, another modal route over it, is no
	// arrival.
	const drawn = useRef<Drawn | undefined>(undefined);
	// The entries this page was drawn at without a step to another between: the entry under a sheet, the sheet's own.
	const [sharing] = useState(() => new Set<string>());
	const [positions] = useState(() => new EntryPositions(tabStorage()));
	const [kept] = useState(() => scrollerRecord(tabStorage()));
	// The scrollers inside the main area: set by the first layout effect below, which the arrival's follows.
	const scrollers = useRef<Scrollers | undefined>(undefined);
	const arrival = useRef<Arrival | undefined>(undefined);
	// Whether the main area last showed a whole-page view: its offset from before is kept, out of use, until set again.
	const clipped = useRef(false);
	// Whether the main area takes the focus once the page's document gets it: an arrival's, the document lacking it
	// then.
	const owed = useRef(false);
	// Whether the body holds the focus, focused by a script that made it focusable: the active element also where
	// nothing is focused, it says neither by itself, nor by `:focus` at the window's focus event (the browser gives the
	// element that has the focus its own focus events, and `:focus`, only after the window's: measured in Chrome).
	const bodyHeld = useRef(false);
	// The entry the focus was decided at in this arrival: once per arrival at an entry drawn in the main area, also the
	// entry a replace handed the arrival on to.
	const decided = useRef<string | undefined>(undefined);
	// A layout effect, so the unmount takes the position before the main area leaves the document (it reads 0 then), and
	// before the frame mounted in its place (an apply of the chrome, the page mounted anew at an apply's end) reads it.
	// The frame runs the leave as the main area's element goes (`leaving`): React takes apart what the main area holds
	// before it reaches this hook's component, which comes after the main area in the tree, and a view drawn through a
	// portal (a session area's panes) is out of the document by then, its scroller with no position to keep.
	useLayoutEffect(() => {
		// Set: the frame always renders the main area, and effects run after the commit that attached it.
		const element = main.current!;
		const inside = new Scrollers(element);
		scrollers.current = inside;
		const leave = (gone?: "replaced") => {
			// A view that scrolled the main area while a restore waited has the position: the restore gives way first.
			if (arrival.current?.kind === "restoring") arrival.current.restore.yielded();
			const at = arrival.current;
			// Not when the current entry moved on before the frame drew it (two steps in one task): the main area's
			// position is no entry's the frame knows. A page still loading drew none of its scrollers.
			if (at === undefined || at.kind === "loading" || at.entry !== currentId()) return;
			// Not for the entry a replace puts an end to: its position would only push out reachable entries' (a view's
			// route replaced at each pick).
			const entries = [...sharing].filter((each) => gone === undefined || each !== at.entry);
			if (entries.length === 0) return;
			const taken = inside.take();
			for (const each of entries) kept.set(each, taken);
			if (at.kind !== "drawn" || clipped.current) return;
			for (const each of entries) positions.set(each, [element.scrollTop, element.scrollLeft]);
		};
		const stepping = (event: NavigateEvent) => leave(event.navigationType === "replace" ? "replaced" : undefined);
		const hidden = () => leave();
		// A replace keeping what draws the main area (the address but its piece and its modal route: a view writing its
		// route in place, as one may on mount, a modal route's section) hands the entry's position and its arrival (a
		// restore waiting goes on) to the new entry at once, before a step in the same task can leave it, also before the
		// frame drew the replaced entry (a view writing its piece from a layout effect); a replace putting another
		// target, app or view in place hands nothing on. A move that changes only the modal route is decided where the frame
		// draws (below), whichever event told it.
		const replaced = (event: NavigationCurrentEntryChangeEvent) => {
			const now = navigation.currentEntry;
			if (now === null || event.navigationType !== "replace") return;
			const [from, to] = [pageUrl(event.from.url), pageUrl(now.url)];
			if (from === undefined || to === undefined || !sameDrawing(from, to)) return;
			positions.move(event.from.id, now.id);
			kept.move(event.from.id, now.id);
			if (sharing.delete(event.from.id)) sharing.add(now.id);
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
		// window is back): the main area is focusable no more. Only then: the main area that lost the focus to nothing
		// (the window away, a host that made the document inert, the Windows app's cover, which gives it back) stays so.
		// Heard in the capture phase: before a view's own handlers, which may stop it or take the control away.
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
		// the keyboard's scrolling keys scroll the pressed node's scroller (a view's own pane), not the main area; a
		// focus owed is given up with it (the press brought the window's focus back to a framed page). Heard in the
		// capture phase, before the browser moves the focus.
		const pressed = () => {
			owed.current = false;
			element.removeAttribute("tabindex");
		};
		leaving.current = leave;
		navigation.addEventListener("navigate", stepping);
		navigation.addEventListener("currententrychange", replaced);
		addEventListener("pagehide", hidden);
		addEventListener("focus", handed);
		addEventListener("blur", framed);
		document.addEventListener("focus", focused, { capture: true });
		document.addEventListener("blur", blurred, { capture: true });
		element.addEventListener("pointerdown", pressed, { capture: true });
		return () => {
			if (leaving.current === leave) leaving.current = undefined;
			// Left already where the frame ran it as the main area's element went (its ref let go of it).
			if (main.current !== null) leave();
			navigation.removeEventListener("navigate", stepping);
			navigation.removeEventListener("currententrychange", replaced);
			removeEventListener("pagehide", hidden);
			removeEventListener("focus", handed);
			removeEventListener("blur", framed);
			document.removeEventListener("focus", focused, { capture: true });
			document.removeEventListener("blur", blurred, { capture: true });
			element.removeEventListener("pointerdown", pressed, { capture: true });
			if (arrival.current?.kind === "restoring") arrival.current.restore.stop();
			inside.close();
		};
	}, [main, positions, kept, leaving, sharing]);
	// A layout effect: the entry's page is drawn, not yet painted. Not while it loads: the main area's position set then
	// would be clamped to the loading page's height. A known limit: a page going back to loading on the same entry is
	// clamped so and not put back when its view draws again (the arrival is drawn already); no known action
	// does it.
	useLayoutEffect(() => {
		if (!caughtUp) return;
		const element = main.current!;
		const last = drawn.current;
		drawn.current = { entry, screen, url };
		if (last?.screen !== screen || pageUrl(last.url)?.href !== pageUrl(url)?.href) sharing.clear();
		sharing.add(entry);
		// Only the modal route changed since the frame drew last (opened, closed, its piece, by any move and either event):
		// the arrival and the focus decided go on at this entry; the entry left keeps its position.
		if (last !== undefined && last.entry !== entry && modalRouteOnly(last, screen, url)) {
			const at = arrival.current;
			if (at?.entry === last.entry) arrival.current = { ...at, entry };
			if (decided.current === last.entry) decided.current = entry;
		}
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
	}, [main, entry, screen, url, caughtUp, shows, positions, kept, sharing]);
}

/**
 * Whether the entry at `url` of screen `screen` shows what `last` drew under another modal route (or none): the same
 * screen and the same page, the address but its modal route. A sheet's entry has the address of the one under it: an
 * arrival.
 */
function modalRouteOnly(last: Drawn, screen: string, url: string): boolean {
	if (last.screen !== screen || last.url === url || screen === "") return false;
	const [before, after] = [pageUrl(last.url), pageUrl(url)];
	return before !== undefined && after !== undefined && before.href === after.href;
}

/** The page's part of an entry's address (`pageOf`: its modal route left out); none for an opaque origin's. */
function pageUrl(url: string | null): URL | undefined {
	if (url === null || url === "") return undefined;
	const at = new URL(url);
	return new URL(pageOf(at.pathname + at.search), at.origin);
}

/**
 * Whether two pages' addresses have the main area drawn the same way: the same address but its piece (`route.ts`:
 * everything after a `-` segment is the piece of what draws the main area), its query the same (`?app=`, `?view=`). A
 * malformed address has none.
 */
function sameDrawing(a: URL, b: URL): boolean {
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

/** The current entry's address in full (`""` where it has none: an opaque origin). */
function currentUrl(): string {
	return navigation.currentEntry?.url ?? "";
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
 * Gives the main area `element` the focus where the page's document has it and nothing holds it (a modal route closed
 * whose opener is gone), as an arrival does.
 */
export function focusMain(element: HTMLElement): void {
	if (document.hasFocus() && !focusHeld(false)) takeFocus(element);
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
