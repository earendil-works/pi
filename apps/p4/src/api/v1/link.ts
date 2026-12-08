// The link base (target §21, "The chrome"): where a link to an address of the page's own goes outside the page. A
// framing host (the Radius shell) gives one, its page of the Pi; the host bridge contributes it to `LinkBase`, which the
// base's page facet serves. Both ways of the rule live here: `useLinkHref` puts an address under the base, so Copy Link
// and a Ctrl or middle click reach the host's page, never the bare Pi origin; `ownAddress` takes a link's URL back to
// the address it names, so a plain click on it moves the page in place (`follow-links.ts`). Browser only, but
// `ownAddress` is pure.

import { defineRegistry } from "@earendil-works/chord";
import { useRegistry } from "@earendil-works/chord/react";
import { useCallback } from "react";
import { routeOf } from "./route.ts";

/**
 * The link base the page's host gave, checked, without a trailing `/`; `null` while none is given. The first
 * contribution that is not `null` is the one.
 */
export const LinkBase = defineRegistry<string | null, string | null>("p4.link-base", { version: 1 });

/**
 * The `href` of a link to an address of the page's own, `path` (`/w/<pi>/<ws>?app=<app>`), as a function: under the
 * host's link base while one is given (`/` is the base itself), else `path`. The function stays the same while the base
 * does.
 */
export function useLinkHref(): (path: string) => string {
	const base = useRegistry(LinkBase) ?? null;
	// One function while the base stays: lists memoize their rows on it.
	return useCallback((path: string) => (base === null ? path : path === "/" ? base : `${base}${path}`), [base]);
}

/**
 * The address `url` names, when the page can show it: an http(s) URL on the page's own `origin`, its path and query;
 * or one under `base` (a link base, `null`: none), what follows the base at a segment boundary (nothing is `/`) and
 * its query; the fragment dropped, nothing decoded. `undefined` for any other URL, one that does not parse, and an
 * address that is not one local path (`//host/…`) or that the router does not read (`/x/<plugin>/…`, `/_p4/…`,
 * `/fonts/…`): those are the browser's to follow.
 */
export function ownAddress(url: string, origin: string, base: string | null): string | undefined {
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		// A trust boundary: a link's `href` is any content's, and one the browser can't parse stays as written.
		return undefined;
	}
	// A `blob:` or `javascript:` URL may carry the page's origin; only http(s) names an address.
	if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined;
	const address =
		parsed.origin === origin ? parsed.pathname + parsed.search : base === null ? undefined : underBase(parsed, base);
	// `routeOf` reads its text against an origin of its own: `//host/me` would name another host's path there.
	if (address === undefined || address.startsWith("//")) return undefined;
	return routeOf(address).kind === "unknown" ? undefined : address;
}

/** What `url` names under `base`, `useLinkHref`'s inverse; `undefined` when it is not under it. */
function underBase(url: URL, base: string): string | undefined {
	const at = new URL(base);
	if (url.origin !== at.origin) return undefined;
	// A checked base has no trailing `/`, but a bare origin's path is `/`: its addresses start right after the origin.
	const path = at.pathname === "/" ? "" : at.pathname;
	if (url.pathname !== path && !url.pathname.startsWith(`${path}/`)) return undefined;
	return (url.pathname.slice(path.length) || "/") + url.search;
}
