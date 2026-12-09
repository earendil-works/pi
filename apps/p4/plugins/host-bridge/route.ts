// The page's route as the host sees it (`spec/README.md`, "Capabilities", `route`): reported at each host `hello` and
// each change of the history entry, and the host's `navigate` followed through p4's history owner. Saying `push` or
// `replace` lets a host mirror the history without guessing from `history.length`, which a push at the cap leaves.

import { navigate, redirect } from "@earendil-works/p4/v1/web";
import { isRouteKey, type RouteEntry, TITLE_MAX } from "./spec/schemas.ts";
import { codePointsEnd } from "./spec/wire.ts";

/** Follows the page's route, telling `report` the key, title and entry of each new one at once; `stop` ends it. */
export class PageRoute {
	readonly #report: (key: string, title: string, entry: RouteEntry) => void;
	/** The key reported last: a change that keeps it in its entry (a `replaceState` of the same address) is none. */
	#last: string | undefined;
	// The Navigation API's entry change sees every move of p4's history owner, so the base needs no hook of its own.
	readonly #changed = (event: NavigationCurrentEntryChangeEvent): void =>
		this.#tell(event.navigationType === "push" ? "push" : "replace");
	// WebKit fires only `popstate` when a cross-origin frame goes Back; where both fire, the second finds the key told.
	readonly #popped = (): void => this.#tell("replace");
	/**
	 * The Navigation API, where the browser has it (feature detection: p4's page needs it, but the shared stand-in runs
	 * this in any host's web view, and without it reports its first route and traversals only).
	 */
	readonly #navigation = typeof navigation === "undefined" ? undefined : navigation;

	constructor(report: (key: string, title: string, entry: RouteEntry) => void) {
		this.#report = report;
		this.#navigation?.addEventListener("currententrychange", this.#changed);
		addEventListener("popstate", this.#popped);
		this.#tell("replace");
	}

	/**
	 * Tells the host the current route again, also unchanged (a new `hello`: the host starts over; a `navigate` to
	 * where the page is).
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
		// Nothing moves, so no entry change would report it: the host waits for a `route` to settle the move it asked for.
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
		// p4's page sets no title of its own: the document's at the entry change is the one that goes with it.
		const title = document.title;
		this.#report(key, title.slice(0, codePointsEnd(title, TITLE_MAX)), entry);
	}
}

/** The page's route key: its path and query. */
function current(): string {
	return location.pathname + location.search;
}
