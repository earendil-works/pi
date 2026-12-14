// Auth's callback route (`OAUTH_CALLBACK_PATH`): the browser's return from a provider's sign-in page, a public
// navigation from another site, delivered only to the matching, still-running attempt, once (`OAuthReturnReceiver`:
// Auth's own and every other flow's that returns the browser to Pi), answered with a static page that says Pi received
// the reply (the flow's exchange is still ahead), or that it couldn't finish.

import { createHash } from "node:crypto";
import type { FacetSelf } from "@earendil-works/p4/v1";
import { Http, type HttpResponse } from "@earendil-works/p4/v1/server";
import { OAUTH_CALLBACK_PATH, type OAuthReturnHandler } from "./contract.server.ts";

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

/** The page's one stylesheet: the system font, the text centred, light and dark. */
const STYLE =
	"html{color-scheme:light dark;font:16px/1.5 system-ui,sans-serif;background:#fff;color:#1d1d1f}" +
	"body{margin:0;min-height:100vh;display:grid;place-items:center;padding:1.5rem;box-sizing:border-box}" +
	"p{max-width:28rem;margin:0;text-align:center}" +
	"@media (prefers-color-scheme:dark){html{background:#1c1c1e;color:#f2f2f7}}";

/** The page's head: its viewport, both colour schemes, its title and `STYLE`. */
const HEAD =
	'<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
	`<meta name="color-scheme" content="light dark"><title>Signing in</title><style>${STYLE}</style>`;

/** `STYLE`'s hash, as the CSP's `style-src` allows it. */
const STYLE_HASH = `sha256-${createHash("sha256").update(STYLE).digest("base64")}`;

/**
 * A static answer, without scripts, links or other resources (the address carries an authorization code): its text
 * centred in the system font, light or dark as the system is, from one inline stylesheet its CSP allows by hash.
 */
function page(result: "invalid" | "denied" | "received"): HttpResponse {
	// Received is no sign-in yet: the flow still exchanges the code (and an MCP server's Settings keeps it), and may fail.
	const message =
		result === "received"
			? "Pi received the reply. You can close this tab and go back to Pi to finish signing in."
			: "Pi couldn't finish signing in. Go back to Pi and try again.";
	return {
		kind: "html",
		status: result === "invalid" ? 400 : 200,
		body: `<!doctype html><html lang="en">${HEAD}<p>${message}</p></html>`,
		headers: {
			"Cache-Control": "no-store",
			"Referrer-Policy": "no-referrer",
			"Content-Security-Policy": `default-src 'none'; style-src '${STYLE_HASH}'; frame-ancestors 'none'; sandbox`,
		},
	};
}
