// The page's links to its own addresses (target §21, "Back, reload, links"): the link base and the page's one listener.
// Addresses go under the link base a framing host (the Radius shell) gives, so Copy Link and a Ctrl or middle click
// reach the host's page, never the bare Pi origin. A plain click on an own link moves the page without a load
// (`navigate`, which decides from the address whether it is a step); every other click stays the browser's. Browser
// only, but `ownAddress` is pure.

import { defineRegistry } from "@earendil-works/chord";
import { useRegistry } from "@earendil-works/chord/react";
import { useCallback } from "react";
import { sameTarget } from "../../../things/target-key.ts";
import { pageAddress } from "../shared/app-prefix.ts";
import type { ModalRouteId } from "../shared/ids.ts";
import { currentAddress, modalRoutePath, navigate, pageOf, reactivateScreen, routeOf, useAddress } from "./route.ts";

/**
 * The link base the page's host gave, checked, without a trailing `/`; `null` while none is given. The first
 * contribution that is not `null` is the one.
 */
export const LinkBase = defineRegistry<string | null, string | null>("pi.link-base", { version: 1 });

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
 * The `href` of a link opening modal route `modalRoute` at `piece` over the page the address shows (`modalRoutePath`),
 * under the host's link base (`useLinkHref`), as a function: one function while the page's part of the address and the
 * base stay.
 */
export function useModalRouteHref(): (modalRoute: ModalRouteId, piece?: readonly string[]) => string {
	const page = useAddress();
	const href = useLinkHref();
	return useCallback(
		(modalRoute: ModalRouteId, piece: readonly string[] = []) => href(modalRoutePath(page, modalRoute, piece)),
		[href, page],
	);
}

/**
 * The address `url` names, when the page can show it: an http(s) URL on the page's own `origin`, its path and query (the
 * installed app's prefix left out: an address copied out of its window); or
 * one under `base` (a link base, `null`: none), what follows the base at a segment boundary (nothing is `/`) and its
 * query; the fragment dropped, nothing decoded. `undefined` for any other URL, one that does not parse, and an address
 * that is not one local path (`//host/…`) or that the router does not read (`/x/<plugin>/…`, `/_pi-roam/…`,
 * `/fonts/…`): those are the browser's to follow. A modal route over the page shown at `here` (the address the page is
 * at, its path and query) is the page's to open whatever that page is, one at an address the router does not read too:
 * no service's URL is ever the page shown.
 */
export function ownAddress(url: string, origin: string, base: string | null, here: string): string | undefined {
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
		parsed.origin === origin
			? pageAddress(parsed.pathname + parsed.search)
			: base === null
				? undefined
				: underBase(parsed, base);
	// `routeOf` reads its text against an origin of its own: `//host/x` would name another host's path there.
	if (address === undefined || address.startsWith("//")) return undefined;
	if (routeOf(address).kind !== "unknown") return address;
	const page = pageOf(address);
	return page !== address && page === pageOf(here) ? address : undefined;
}

/** What `url` names under `base`, `useLinkHref`'s inverse; `undefined` when it is not under it. */
function underBase(url: URL, base: string): string | undefined {
	const at = new URL(base);
	if (url.origin !== at.origin) return undefined;
	// A checked base has no trailing `/`, but a bare origin's path is `/`: its addresses start right after the origin.
	const path = at.pathname === "/" ? "" : at.pathname;
	// machine-paths: an address's path, never a machine's.
	if (url.pathname !== path && !url.pathname.startsWith(`${path}/`)) return undefined;
	return (url.pathname.slice(path.length) || "/") + url.search;
}

/**
 * For the base's page facet only (plugins never call it): follows a plain click on a link to an address of the page's
 * own, on the document, without a load (`navigate`: a step, or in place where the link names another piece of the modal
 * route open); `base` gives the link base at each click (`null`: none). Answers its stop. It never asks `isTrusted`
 * (Base UI clicks a menu item for a key) nor `isConnected` (a menu closing on the click may have removed the link
 * already).
 */
export function followLinks(base: () => string | null): () => void {
	const followed = (event: MouseEvent) => {
		if (!event.cancelable || event.defaultPrevented || event.button !== 0) return;
		if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		const link = linkOf(event);
		if (link === undefined) return;
		const here = currentAddress();
		const address = ownAddress(link.href, location.origin, base(), here);
		if (address === undefined) return;
		event.preventDefault();
		if (link.hasAttribute("data-pi-roam-reactivate") && pageOf(here) === here && namesScreen(address, here))
			reactivateScreen();
		else navigate(address);
	};
	document.addEventListener("click", followed);
	return () => document.removeEventListener("click", followed);
}

/** An arrival with an explicit app or view can name the screen already shown at its full address. */
function namesScreen(address: string, here: string): boolean {
	if (address === here) return true;
	if (pageOf(address) !== address) return false;
	const to = routeOf(address);
	const current = routeOf(here);
	if (to.kind !== "at" || current.kind !== "target" || !sameTarget(to.target, current.target)) return false;
	const a = to.face;
	const b = current.face;
	const sameFace =
		(a.kind === "app" && b.kind === "app" && a.app === b.app) ||
		(a.kind === "view" && b.kind === "view" && a.view === b.view);
	return (
		sameFace && to.piece.length === current.piece.length && to.piece.every((part, i) => part === current.piece[i])
	);
}

/** The link `event` was a click on, when the page may follow it in place; `undefined` for the browser's own. */
function linkOf(event: MouseEvent): HTMLAnchorElement | undefined {
	// The path as dispatched: inside a shadow root too, and with the link already removed by a handler before this one.
	const link = event.composedPath().find((target) => target instanceof HTMLAnchorElement);
	if (link === undefined || !link.hasAttribute("href") || link.hasAttribute("download")) return undefined;
	// A browsing context's name is case-sensitive, but the keyword `_self` is not.
	if ((link.target !== "" && link.target.toLowerCase() !== "_self") || link.isContentEditable) return undefined;
	return sameDocument(link.href, location.href) ? undefined : link;
}

/** Whether `href` is a fragment of the document at `current`: a `#` after this very address. */
function sameDocument(href: string, current: string): boolean {
	const at = href.indexOf("#");
	return at !== -1 && href.slice(0, at) === current.split("#", 1)[0];
}
