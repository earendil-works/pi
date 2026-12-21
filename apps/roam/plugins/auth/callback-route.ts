// Auth's callback route (`OAUTH_CALLBACK_PATH`): the browser's return from a provider's sign-in page.
// A public navigation from another site: delivered only to the matching, still-running attempt, once. Its page says Pi
// received the reply (the flow's exchange is still ahead), or that it couldn't finish.

import { createHash } from "node:crypto";
import type { FacetSelf } from "@earendil-works/pi-roam/v1";
import { Http, type HttpResponse, OAUTH_PAGE_STYLE } from "@earendil-works/pi-roam/v1/server";
import { OAUTH_CALLBACK_PATH, type OAuthReturnHandler } from "./contract.server.ts";
import { returnPageHtml } from "./return-page.ts";

/** Serves the callback; it runs for nobody, even when the browser is signed in. */
export function serveCallbackRoute(self: FacetSelf, returns: OAuthReturnHandler): void {
	self.contribute(Http, {
		routes: {
			[`GET ${OAUTH_CALLBACK_PATH}`]: {
				crossSite: true,
				// A `HEAD` (Chord serves it from this route) claims nothing.
				handler: async (request) => page(request.method === "GET" ? returns.receive(request) : "invalid"),
			},
		},
	});
}

/** The page's stylesheet's hash, as the CSP's `style-src` allows it. */
const STYLE_HASH = `sha256-${createHash("sha256").update(OAUTH_PAGE_STYLE).digest("base64")}`;

/**
 * A static answer, without scripts, links or other resources (the address carries an authorization code), from one
 * inline stylesheet its CSP allows by hash.
 */
function page(result: "invalid" | "denied" | "received"): HttpResponse {
	return {
		kind: "html",
		status: result === "invalid" ? 400 : 200,
		body: returnPageHtml(result === "received" ? "received" : "failed"),
		headers: {
			"Cache-Control": "no-store",
			"Referrer-Policy": "no-referrer",
			"Content-Security-Policy": `default-src 'none'; style-src '${STYLE_HASH}'; frame-ancestors 'none'; sandbox`,
		},
	};
}
