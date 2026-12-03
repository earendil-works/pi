// The page's route as the host sees it (`bridge.ts`: the capability `route`, `navigate`): while its host speaks it,
// the page tells it where it is at each host `hello` and after every change of its history entry (a link followed, a
// redirect, Back and Forward), saying whether the change added an entry (`push`) or not (`replace`: a replace, a
// traversal, a reload, the route told again), so a host mirroring the page's history knows whose each entry is without
// guessing from `history.length` (which a push after Back, or at the browser's cap, leaves as it is: ERNDL-1199, review
// round 11), and goes where the host asks without a reload. A route's key is p4's address as text, its path and query
// (`/w/<pi>/<ws>/-/<piece>?app=<app>`, target §21); the host never reads it. The change is the standard Navigation
// API's `currententrychange`, which sees every move of p4's history owner (`page-history.ts`: a push, a replace, a
// traversal, a sheet's entry) as well as `pushState` and `replaceState`, so the base needs no hook of its own. p4's page
// needs the API (without it the page says the browser is too old and starts no plugin); the shared stand-in
// (`test/fixture/`) runs this code in any host's web view, so it looks for it, and without it reports its first route
// and traversals only. The page listens to `popstate` too: WebKit 26.5 fires only `popstate` when a cross-origin frame
// goes Back, and the shell's address stayed behind (Astra, review round 4). Where both fire for one step (Chromium), the
// second finds the key reported already and says nothing. The title is the document's at the entry change: p4's page
// sets no title of its own (its template's "Pi"), so a title goes with the entry change that shows it.
//
// The joint history of a framed page is written by the page alone: the host never pushes an entry for a move within
// its own Pi, it sends `navigate` instead, saying which entry (ERNDL-1199, review rounds 3 and 4). So the page follows
// it with a push (`navigate` of `/v1/web`), the step's only entry, or in place of its current entry (`redirect`), both
// through p4's history owner, and Back and Forward step through the page's moves. A `navigate` to where the page is
// already moves nothing, and the page reports its route again: the host waits for a `route` to settle the move it asked
// for (its pending destination), and no entry change would bring one (review round 6).

import { navigate, redirect } from "@earendil-works/p4/v1/web";
import { isRouteKey, type RouteEntry } from "./bridge.ts";

/** Follows the page's route, telling `report` the key, title and entry of each new one at once; `stop` ends it. */
export class PageRoute {
	readonly #report: (key: string, title: string, entry: RouteEntry) => void;
	/** The key reported last: a change that keeps it in its entry (a `replaceState` of the same address) is none. */
	#last: string | undefined;
	readonly #changed = (event: NavigationCurrentEntryChangeEvent): void =>
		this.#tell(event.navigationType === "push" ? "push" : "replace");
	readonly #popped = (): void => this.#tell("replace");
	/** The Navigation API, where the browser has it (feature detection: see the header). */
	readonly #navigation = typeof navigation === "undefined" ? undefined : navigation;

	constructor(report: (key: string, title: string, entry: RouteEntry) => void) {
		this.#report = report;
		this.#navigation?.addEventListener("currententrychange", this.#changed);
		addEventListener("popstate", this.#popped);
		this.#tell("replace");
	}

	/**
	 * Tells the host the current route again, also unchanged (a new `hello`: the host starts over; a `navigate` to where
	 * the page is).
	 */
	again(): void {
		this.#last = undefined;
		this.#tell("replace");
	}

	/**
	 * Shows the route `key` (the host's `navigate`, its shape already checked) without a reload, in a new history entry
	 * (`push`) or in place of the current one (`replace`); where the page is already, it reports its route again
	 * instead; whether `key` is a route of the page's own (else nothing happens).
	 */
	go(key: string, entry: RouteEntry): boolean {
		if (!isRouteKey(key)) return false;
		// Nothing moves: the route again settles the host's move (see the header).
		if (key === current()) {
			this.again();
			return true;
		}
		if (entry === "push") navigate(key);
		else redirect(key);
		return true;
	}

	/** Stops following the route. */
	stop(): void {
		this.#navigation?.removeEventListener("currententrychange", this.#changed);
		removeEventListener("popstate", this.#popped);
	}

	#tell(entry: RouteEntry): void {
		const key = current();
		// A route of the page's own never fails the rule; an address longer than a key may be is not reported. A push
		// of the same address is a new entry all the same.
		if ((key === this.#last && entry === "replace") || !isRouteKey(key)) return;
		this.#last = key;
		this.#report(key, document.title.slice(0, TITLE_MAX), entry);
	}
}

/** The longest title `route` carries (`bridge.ts`). */
const TITLE_MAX = 256;

/** The page's route key: its path and query. */
function current(): string {
	return location.pathname + location.search;
}
