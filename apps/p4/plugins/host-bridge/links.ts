// Links the person opens outside the page while a host gives a link base (`bridge.ts`, `Values`; Radius only):
// a link to a page of the Pi's own opened in a new tab or window (a click with Cmd, Ctrl or Shift, a middle click, or a
// plain click on a link with `target="_blank"`) opens the host's page of that route (`<link base><key>`), not the bare
// Pi origin, which a tab of its own cannot use (the shell's frame holds the Pi's sign-in, ERNDL-1199). Any other plain
// click stays the page's. What the browser reads from the link itself (Copy Link, the context menu's Open in New Tab)
// is its `href`: the link base is told on (`told`, the web facet's `LinkBase`, `contract.web.ts`), and a plugin that
// renders a link builds its `href` under it (`useLinkHref`: the chrome's links), so a person copies what a Ctrl click
// opens; such a link is no longer on the page's origin, and the browser opens it itself.
//
// The link base is checked here, where it is used (a trust boundary: the host's value): an absolute http(s) URL on the
// host's own origin (where its message came from), without a query or fragment; another is ignored.

import { isRouteKey } from "./bridge.ts";

/** Opens the page's own links under the link base, while one is given; `stop` ends it. */
export class HostLinks {
	/** Told the link base at each change (`null`: none). */
	readonly #told: (base: string | null) => void;
	/** The link base, without a trailing `/`; `undefined` while none is given. */
	#base: string | undefined;
	readonly #clicked = (event: MouseEvent): void => {
		if (this.#base === undefined || event.defaultPrevented || event.button > 1) return;
		const link = ownLink(event);
		if (link === undefined) return;
		const modified = event.button === 1 || event.metaKey || event.ctrlKey || event.shiftKey;
		if (!modified && link.target !== "_blank") return;
		event.preventDefault();
		open(`${this.#base}${link.key === "/" ? "" : link.key}`, "_blank", "noopener");
	};

	constructor(told: (base: string | null) => void) {
		this.#told = told;
		addEventListener("click", this.#clicked);
		addEventListener("auxclick", this.#clicked);
	}

	/** Takes `base`, given by the host on `origin` (none: no link base), or none when it is not a link base there. */
	use(base: string | undefined, origin: string | undefined): void {
		const next = base === undefined || origin === undefined ? undefined : checked(base, origin);
		if (next === this.#base) return;
		this.#base = next;
		this.#told(next ?? null);
	}

	/** Stops opening links. */
	stop(): void {
		removeEventListener("click", this.#clicked);
		removeEventListener("auxclick", this.#clicked);
	}
}

/** `base` without a trailing `/` when it is an absolute http(s) URL on `origin` with no query or fragment. */
function checked(base: string, origin: string): string | undefined {
	let url: URL;
	try {
		url = new URL(base);
	} catch {
		return undefined;
	}
	// No `?` or `#` at all: an empty query or fragment parses to none, but is one.
	if (url.origin !== origin || /[?#]/u.test(base) || !/^https?:$/u.test(url.protocol)) return undefined;
	return url.href.replace(/\/$/u, "");
}

/**
 * The route key of the link `event` hit (its path and query) and its target, when it is a link to a page of the Pi's
 * own that opens in the page's window or a new one; `undefined` for anything else (another origin, a download, a
 * fragment of this page, another target).
 */
function ownLink(event: MouseEvent): { readonly key: string; readonly target: string } | undefined {
	for (const target of event.composedPath()) {
		if (!(target instanceof HTMLAnchorElement)) continue;
		if (target.hasAttribute("download") || !["", "_self", "_blank"].includes(target.target)) return undefined;
		const url = new URL(target.href, location.href);
		if (url.origin !== location.origin) return undefined;
		if (url.pathname === location.pathname && url.search === location.search && url.hash !== "") return undefined;
		const key = url.pathname + url.search;
		return isRouteKey(key) ? { key, target: target.target } : undefined;
	}
	return undefined;
}
