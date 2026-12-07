// The host bridge's web contract (`/v1/web`): where a link to a page of the Pi's own goes outside the page. A framing
// host gives a link base (the Radius shell's page of the Pi), checked and held in `LinkBase`. A link's `href` comes from
// `useLinkHref`, so Copy Link and a Ctrl or middle click reach the host's page, never the bare Pi origin; a plain pick
// still goes to `followLink`, which follows the route in place.

import { useRegistry } from "@earendil-works/p4/v1/web";
import { useCallback } from "react";
import { hostBridgePlugin } from "./plugin.ts";

/** The link base the page's host gave, checked, without a trailing `/`; `null` while none is given. */
export const LinkBase = hostBridgePlugin.registry<string | null, string | null>("link-base", { version: 1 });

/**
 * The `href` of a link to a route of the page's own, `path` (`/w/<pi>/<ws>?app=<app>`), as a function: under the host's
 * link base while one is given (`/` is the base itself), else `path`. The function stays the same while the base does.
 */
export function useLinkHref(): (path: string) => string {
	const base = useRegistry(LinkBase) ?? null;
	// One function while the base stays: lists memoize their rows on it.
	return useCallback((path: string) => (base === null ? path : path === "/" ? base : `${base}${path}`), [base]);
}
