// The page's route as the host sees it (`bridge.ts`: `route` and `navigate`): the page tells its host where it is once
// its bridge starts and after every change of its history entry (a link followed, a redirect, Back and Forward), and
// goes where the host asks without a reload. The change is the standard Navigation API's `currententrychange`, which
// sees `pushState` and `replaceState` as well as traversals, so p3's base needs no hook of its own; every browser the
// shell supports has it (Chromium 102, Safari 26.2, Firefox 147). The page listens to `popstate` too: WebKit 26.5 fires
// only `popstate` when a cross-origin frame goes Back, and the shell's address stayed behind (Astra, review round 4).
// Where both fire for one step (Chromium), the second finds the key reported already and says nothing. Without the
// Navigation API the page reports its first route and traversals only (p3's own navigation event is a name of p3's
// base, which this plugin does not follow). The title is the document's at the entry change: one a view sets later goes
// only with the next change (to do in p4's port: follow the title's own changes too).
//
// The joint history of a framed page is written by the page alone: the host never pushes an entry for a move within
// its own Pi, it sends `navigate` instead, saying which entry (ERNDL-1199, review rounds 3 and 4). So the page follows
// it with a push (`navigate` of `/v1/web`), the step's only entry, or in place of its current entry (`redirect`), and
// Back and Forward step through the page's moves. A `navigate` to where the page is already moves nothing, and the page
// reports its route again: the host waits for a `route` to settle the move it asked for (its pending destination), and
// no entry change would bring one (review round 6).

import { navigate, redirect } from "@earendil-works/p3/v1/web";
import { isRouteKey } from "./bridge.ts";

/** Follows the page's route, telling `report` the key and title of each new one at once; `stop` ends it. */
export class PageRoute {
	readonly #report: (key: string, title: string) => void;
	/** The key reported last: a change that keeps it (a `replaceState` of the same address) is none for the host. */
	#last: string | undefined;
	readonly #changed = (): void => this.#tell();
	/** The Navigation API, where the browser has it (feature detection: see the header). */
	readonly #navigation = typeof navigation === "undefined" ? undefined : navigation;

	constructor(report: (key: string, title: string) => void) {
		this.#report = report;
		this.#navigation?.addEventListener("currententrychange", this.#changed);
		addEventListener("popstate", this.#changed);
		this.#tell();
	}

	/**
	 * Tells the host the current route again, also unchanged (a new `hello`: the host starts over; a `navigate` to where
	 * the page is).
	 */
	again(): void {
		this.#last = undefined;
		this.#tell();
	}

	/**
	 * Shows the route `key` (the host's `navigate`, its shape already checked) without a reload, in a new history entry
	 * (`push`) or in place of the current one (`replace`); where the page is already, it reports its route again
	 * instead; whether `key` is a route of the page's own (else nothing happens).
	 */
	go(key: string, entry: "push" | "replace"): boolean {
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
		removeEventListener("popstate", this.#changed);
	}

	#tell(): void {
		const key = current();
		// A route of the page's own never fails the rule; an address longer than a key may be is not reported.
		if (key === this.#last || !isRouteKey(key)) return;
		this.#last = key;
		this.#report(key, document.title.slice(0, TITLE_MAX));
	}
}

/** The longest title `route` carries (`bridge.ts`). */
const TITLE_MAX = 256;

/** The page's route key: its path and query. */
function current(): string {
	return location.pathname + location.search;
}
