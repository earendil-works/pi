// The `radius` sign-in provider (`/_p4/sign-in/radius/`): where the Radius shell sends a frame whose page has no
// sign-in (host bridge, "Signed out"), so the person Radius vouches for is signed in to this Pi on its Radius origin.
// p4's page starts only with a sign-in token in its origin's storage, and the relay carries no cookie, so the
// provider's page posts back to its route, keeps the token the answer brings and opens the shell's route in place.
// Without a route hint it opens `/` and lets the shell load the address it holds. The route signs in only a request
// the host link relayed (`remote-mark.ts`) for the principal Radius named as this Pi's registered owner (principal id
// and organization, whatever kind Radius names): through `SignInFlow`, the identity (`radius`, that principal's id)
// mapped to the Pi's owner. Anything else is refused (403).

import { type P4Principal, SIGN_IN_STORAGE, type StoreSelf } from "@earendil-works/p4/v1";
import { type HttpRequest, People } from "@earendil-works/p4/v1/server";
import { SIGN_IN_PREFIX, SignInFlow, SignInProviders } from "@earendil-works/p4/v1/server/sign-in";
import { messages } from "./messages.ts";
import { type MarkedPrincipal, principalOf } from "./remote-mark.ts";

/** The provider's name, and so its route's prefix: the sign-in path the Radius shell knows. */
export const PROVIDER = "radius";

/** The provider's page and post. */
const PATH = `${SIGN_IN_PREFIX}${PROVIDER}/`;

/** Contributes the provider on `self`; `owner` answers the principal this Pi is registered for now, if any. */
export function serveRemoteSignIn(self: StoreSelf<P4Principal>, owner: () => MarkedPrincipal | undefined): void {
	self.contribute(SignInProviders, {
		name: PROVIDER,
		title: messages.message("remoteSignIn"),
		routes: {
			"GET /": async (request) =>
				vouched(request, owner()) === undefined
					? { kind: "error", status: 403 }
					: { kind: "html", body: page(request.nonce), headers: { "Cache-Control": "no-store" } },
			"POST /": async (request, ctx) => {
				const principal = vouched(request, owner());
				if (principal === undefined) return { kind: "error", status: 403 };
				// The Pi's owner as the things store has them now.
				const person = await (await ctx.get(People, {})).owner({}, ctx);
				const flow = await ctx.get(SignInFlow, {});
				const subject = principal.principal;
				await flow.identify({ provider: PROVIDER, subject, person: person.person }, ctx);
				const done = await flow.complete(
					// "Radius" names where the sign-in came from on the person's list of sign-ins: a product's name.
					{ provider: PROVIDER, subject, name: person.name, makes: "none", label: "Radius", kind: "browser" },
					ctx,
				);
				if (done.kind !== "signed-in") return { kind: "error", status: 403 };
				return {
					kind: "json",
					value: { token: done.issued.token, open: "/" },
					headers: { "Cache-Control": "no-store" },
				};
			},
		},
	});
}

/** The principal Radius named for `request`, when the host link relayed it and it is `owner`. */
function vouched(request: HttpRequest, owner: MarkedPrincipal | undefined): MarkedPrincipal | undefined {
	const marked = principalOf(request);
	if (marked === undefined || owner === undefined) return undefined;
	return marked.principal === owner.principal && marked.organization === owner.organization ? marked : undefined;
}

/** The stylesheets of p4's pages the page links (the base serves them at stable paths): Niphra Sans, the tokens. */
const STYLESHEETS = ["/fonts/elanor/niphra-sans.css", "/tokens.css"];

/**
 * The provider's page: "Signing in…" while its script (the response's `nonce`) posts to the route, keeps the token the
 * answer brings and opens the held route directly, saving a page load and a second connection; a failure says so.
 * In English (the first catalog): no server-made page picks a language yet (the base's, the sign-in link page, Auth's
 * and MCP's returns alike).
 */
function page(nonce: string): string {
	return [
		"<!doctype html>",
		'<html lang="en">',
		'<meta charset="utf-8">',
		'<meta name="viewport" content="width=device-width, initial-scale=1">',
		"<title>Pi</title>",
		`<p id=status>${messages("remoteSigningIn")}</p>`,
		`<script nonce="${nonce}">`,
		"const status = document.getElementById('status');",
		`fetch(${JSON.stringify(PATH)}, { method: 'POST' })`,
		"  .then((r) => (r.ok ? r.json().catch(() => undefined) : undefined), () => undefined)",
		"  .then((answer) => {",
		`    if (typeof answer?.token === 'string') { localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, answer.token);`,
		// A fragment is untrusted. Keep the origin fixed and take only a path and query that round-trip unchanged
		// (no dot segments, backslashes or fragment), never a protocol-relative URL or a service route like sign-in.
		"      const route = new URLSearchParams(location.hash.slice(1)).get('route');",
		"      if (route?.startsWith('/') && route.length <= 2048 && !route.startsWith('//') && !route.startsWith('/_')) {",
		"        const url = new URL(location.origin + route);",
		"        if (url.pathname + url.search === route) { location.replace(url.href); return; }",
		"      }",
		"      location.replace(answer.open); return; }",
		`    status.textContent = ${JSON.stringify(messages("remoteSignInFailed"))}; });`,
		"</script>",
		// Start the post without waiting for either stylesheet over the relay.
		...STYLESHEETS.map((href) => `<link rel="stylesheet" href="${href}">`),
	].join("\n");
}
