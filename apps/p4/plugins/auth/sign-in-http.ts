// Auth's two HTTP routes. The start: a person's page starts a sign-in for no thing over HTTP, so the attempt gets the
// origin Chord admitted the request from (never an origin from the page's input), the one its redirect catcher sends
// the browser back to. The callback: the browser's return from a provider's sign-in page, a public navigation from
// another site, delivered only to the matching, still-running attempt, once, answered with a static page.
// MCP's own start and callback (`plugins/mcp/sign-in-http.ts`) are to fold into these.

import { createHash } from "node:crypto";
import { type Ctx, checkValue, type FacetSelf, isChordError, obj, type P4Principal, str } from "@earendil-works/p4/v1";
import { Http, type HttpRequest, type HttpResponse } from "@earendil-works/p4/v1/server";
import { CredentialSignIns, type OAuthReturnHandler } from "./contract.server.ts";
import { FlowName } from "./contract.ts";
import { CALLBACK_PATH, START_PATH } from "./own.ts";

/** Serves the start and the callback; the callback runs for nobody, even when the browser is signed in. */
export function serveSignInHttp(self: FacetSelf, returns: OAuthReturnHandler): void {
	self.contribute(Http, {
		routes: {
			[`POST ${START_PATH}`]: { handler: start },
			[`GET ${CALLBACK_PATH}`]: {
				crossSite: true,
				// A `HEAD` (Chord serves it from this route) claims nothing.
				handler: async (request) => page(request.method === "GET" ? returns.receive(request) : "invalid"),
			},
		},
	});
}

/** The start's body: the flow and how it signs in. */
const Start = obj({ flow: FlowName, method: str({ max: 200 }) });

/** The largest start body read. */
const START_LIMIT = 4096;

/** Starts the caller's sign-in of the body's flow and method from the admitted origin: its attempt id. */
async function start(request: HttpRequest, ctx: Ctx): Promise<HttpResponse> {
	const principal = ctx.principal as P4Principal | undefined;
	if (principal?.kind !== "person") return { kind: "error", status: 403 };
	// The page's body: the trust boundary, checked here.
	const body = await request.json(START_LIMIT);
	if (checkValue(Start, body) !== undefined) return { kind: "error", status: 400 };
	const { flow, method } = body as { readonly flow: FlowName; readonly method: string };
	try {
		const signIns = await ctx.get(CredentialSignIns, { person: principal.person });
		const attempt = await signIns.start({ flow, method, browserOrigin: request.origin }, ctx);
		return { kind: "json", value: attempt };
	} catch (error) {
		if (isChordError(error) && error.code === "invalid") return { kind: "error", status: 400 };
		throw error;
	}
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
	const message =
		result === "received"
			? "Signed in. You can close this tab and go back to Pi."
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
