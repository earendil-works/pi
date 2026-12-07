// The host bridge's web contract (`/v1/web`): where a link to a page of the Pi's own goes outside the page. A host
// that frames the page (the Radius shell) gives a link base (`bridge.ts`, `Values.linkBase`), and the bridge holds it
// in `LinkBase` while it is valid (`links.ts`). A plugin that renders a link takes its `href` from `useLinkHref`: the
// address under the link base while there is one, so what a person copies (Copy Link, the browser's menu) is what a
// Ctrl or middle click opens; the page's own route still goes to `followLink`, which a plain pick follows in place.

import { useRegistry } from "@earendil-works/p4/v1/web";
import { useCallback } from "react";
import { hostBridgePlugin } from "./plugin.ts";

/** The link base the page's host gave, checked (`links.ts`), without a trailing `/`; `null` while none is given. */
export const LinkBase = hostBridgePlugin.registry<string | null, string | null>("link-base", { version: 1 });

/**
 * The `href` of a link to a route of the page's own, `path` (`/w/<pi>/<ws>?app=<app>`), as a function: under the host's
 * link base while one is given (`/` is the base itself), else `path`.
 */
export function useLinkHref(): (path: string) => string {
	const base = useRegistry(LinkBase) ?? null;
	// One function while the base stays: lists memoize their rows on it.
	return useCallback((path: string) => (base === null ? path : path === "/" ? base : `${base}${path}`), [base]);
}
