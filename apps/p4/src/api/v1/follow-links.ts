// The page's one listener for links to its own addresses (target §21, "Back, reload, links"): a link site writes only
// `<a href={href(path)}>` (`useLinkHref`), and a plain click on it moves the page in place, a `navigate` through the
// history owner, never a load. Every other click stays the browser's: one it can't cancel, a modifier key or another
// button (a new tab, a window, a download), a link with a target or a download, an edited one, a fragment of this page,
// a link elsewhere or to an address the router does not read (`ownAddress`). Started by the base's page facet; browser
// only.

import { ownAddress } from "./link.ts";
import { navigate } from "./route.ts";

/**
 * For the base's page facet only (plugins never call it): follows a plain click on a link to an address of the page's
 * own, on the document, in place (`navigate`); `base` gives the link base at each click (`null`: none). Answers its
 * stop. It never asks `isTrusted` (Base UI clicks a menu item for a key) nor `isConnected` (a menu closing on the click
 * may have removed the link already).
 */
export function followLinks(base: () => string | null): () => void {
	const followed = (event: MouseEvent) => {
		if (!event.cancelable || event.defaultPrevented || event.button !== 0) return;
		if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		const link = linkOf(event);
		if (link === undefined) return;
		const address = ownAddress(link.href, location.origin, base());
		if (address === undefined) return;
		event.preventDefault();
		navigate(address);
	};
	document.addEventListener("click", followed);
	return () => document.removeEventListener("click", followed);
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
