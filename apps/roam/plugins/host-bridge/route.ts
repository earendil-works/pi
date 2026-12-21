// The page's route as the host sees it (`spec/README.md`, "Capabilities", `route`); the host's `navigate` goes through
// Pi Roam's history owner. Saying `push` or `replace` lets a host mirror the history without guessing from
// `history.length`, which a push at the cap leaves.

import { navigate, replaceAddress } from "@earendil-works/pi-roam/v1/web";
import { isRouteKey, type RouteEntry, TITLE_MAX } from "./spec/schemas.ts";
import { codePointsEnd } from "./spec/wire.ts";

/** Follows the page's route, telling `report` the key, title and entry of each new one at once; `stop` ends it. */
export class PageRoute {
	readonly #report: (key: string, title: string, entry: RouteEntry) => void;
	/**
	 * The key reported last and the history entry it was in (the Navigation API's entry key, which a `replaceState`
	 * keeps): a change that keeps both (a state written in place) is none; a traversal to another entry at the same
	 * address (Back off a sheet) is one.
	 */
	#last: { readonly key: string; readonly entry: string | undefined } | undefined;
	// The Navigation API's entry change sees every move of Pi Roam's history owner, so the base needs no hook of its
	// own.
	readonly #changed = (event: NavigationCurrentEntryChangeEvent): void =>
		this.#tell(event.navigationType === "push" ? "push" : "replace");
	// WebKit fires only `popstate` when a cross-origin frame goes Back; where both fire, the second finds the entry told.
	readonly #popped = (): void => this.#tell("replace");
	/**
	 * The Navigation API, where the browser has it (feature detection: Pi Roam's page needs it, but the shared stand-in
	 * runs this in any host's web view, and without it reports its first route and traversals only).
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
	 * (`push`) or in place of the current one (`replace`, exactly: the key is the page's whole address, its modal route
	 * too), spelled as the page's address spells it (`/w/a?` is `/w/a`, an `é` is `%C3%A9`); where the page is already, it
	 * reports its route again instead; whether `key` is a route of the page's own, also as spelled so (else nothing
	 * happens). The move's entry change always reports its route, also one that leaves the key as it was (a modal route's
	 * field written last), so the host's move is always settled.
	 */
	go(key: string, entry: RouteEntry): boolean {
		// The key as sent first: what the URL parser would read as another origin's (`//evil.example`) never gets to it.
		if (!isRouteKey(key)) return false;
		const url = new URL(key, location.origin);
		const address = url.pathname + url.search;
		// The route the page will report: one it would refuse to report (longer once encoded) is no move to make.
		if (!isRouteKey(address)) return false;
		// Nothing moves, so no entry change would report it: the host waits for a `route` to settle the move it asked for.
		if (address === current()) {
			this.again();
			return true;
		}
		// The host waits for a `route` to settle the move it asked for: the entry change it makes reports, whatever it is.
		this.#last = undefined;
		if (entry === "push") navigate(address);
		else replaceAddress(address);
		return true;
	}

	/** Stops following the route. */
	stop(): void {
		this.#navigation?.removeEventListener("currententrychange", this.#changed);
		removeEventListener("popstate", this.#popped);
	}

	#tell(entry: RouteEntry): void {
		const key = current();
		// A route of the page's own never fails the rule; an address longer than a key may be is not reported, and the
		// host's view of the page is no longer the route told last: coming back to that is news again.
		if (!isRouteKey(key)) {
			this.#last = undefined;
			return;
		}
		const at = this.#navigation?.currentEntry?.key;
		// A push of the same address is a new entry all the same; where both events fire, the second finds this entry
		// told.
		if (this.#last?.key === key && this.#last.entry === at && entry === "replace") return;
		this.#last = { key, entry: at };
		// Pi Roam's page sets no title of its own: the document's at the entry change is the one that goes with it.
		const title = document.title;
		this.#report(key, title.slice(0, codePointsEnd(title, TITLE_MAX)), entry);
	}
}

/** The page's route key: its path and query. */
function current(): string {
	return location.pathname + location.search;
}
