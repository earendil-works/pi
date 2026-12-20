// An address of the page's own as someone else reaches it (`usePublicHref`, target §10): under the Pi's public base when
// a plugin names one (`PublicOrigin`: a relay's page of the Pi, a host name's origin), so an owner on a loopback address
// copies a link others can open.

import { useHeld } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { PublicOrigin } from "./public-origin.ts";

/**
 * `href` (a link's, `useLinks().href`) as an absolute address to hand to someone else, as a function: an absolute one as
 * it is (under a framing host's link base); a path under the Pi's public base while one is named (after it, as a link
 * base takes a path: `/` is the base itself), else at the page's origin. `undefined` until `PublicOrigin` answered
 * (loading, failed or unavailable): a path made then could name the page's local address on a Pi that has a public
 * one, so a caller offers no copy meanwhile. The function stays the same while the base does.
 */
export function usePublicHref(): ((href: string) => string) | undefined {
	const hold = useHeld(PublicOrigin, {}, BASE);
	const base = hold.kind === "ready" ? hold.held.data.base : undefined;
	return useMemo(() => (base === undefined ? undefined : (href: string) => publicHref(href, base)), [base]);
}

/** What `usePublicHref` reads. */
const BASE = ["base"] as const;

/** `href` as `usePublicHref`'s function answers it under `base` (`null`: the page's own origin). */
function publicHref(href: string, base: string | null): string {
	if (base === null || URL.canParse(href)) return new URL(href, location.href).href;
	return href === "/" ? base : `${base}${href}`;
}
