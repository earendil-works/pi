// An address of the page's own as someone else reaches it (`usePublicHref`, target §10): at the Pi's public origin when
// a plugin names one (`PublicOrigin`), so an owner on a loopback address copies a link others can open.

import { useHeld } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { PublicOrigin } from "./public-origin.ts";

/**
 * `href` (a link's, `useLinks().href`) as an absolute address to hand to someone else, as a function: an absolute one as
 * it is (under a framing host's link base); a path at the Pi's public origin while one is named, else at the page's.
 * `undefined` until `PublicOrigin` answered (loading, failed or unavailable): a path made then could name the page's
 * local address on a Pi that has a public one, so a caller offers no copy meanwhile. The function stays the same while
 * the origin does.
 */
export function usePublicHref(): ((href: string) => string) | undefined {
	const hold = useHeld(PublicOrigin, {}, ORIGIN);
	const origin = hold.kind === "ready" ? hold.held.data.origin : undefined;
	return useMemo(
		() => (origin === undefined ? undefined : (href: string) => new URL(href, origin ?? location.href).href),
		[origin],
	);
}

/** What `usePublicHref` reads. */
const ORIGIN = ["origin"] as const;
