// Signing a page out (`SIGN_OUT_PATH`, target §10): a `POST` authenticated as every route that needs a principal is (a
// bearer token, Chord's 401 for none or an ended one), which ends the sign-in it is authenticated as and answers 204.
// Over HTTP, not the page's link: ending the sign-in closes that link, so an answer sent over it would be lost. Only a
// sign-in this plugin's authenticator signed the request in with ends here (its mark on the principal, `issuedHere`):
// another authenticator's is refused (403), whatever its token looks like, so the page never reads as signed out a
// sign-in that goes on. A request whose sign-in a request just before ended (two at once, both authenticated first)
// answers 204 as well: it is ended.

import { contribute, type FacetHost, forbidden, type P4Principal, SIGN_OUT_PATH } from "@earendil-works/p4/v1";
import { Http } from "@earendil-works/p4/v1/server";
import { SignIns } from "./contract.server.ts";
import { signInPlugin } from "./plugin.ts";
import { issuedHere } from "./sign-ins.ts";

/** Serves the sign-out route on `host`. */
export function serveSignOut(host: FacetHost<P4Principal>): void {
	contribute(host, signInPlugin.id("sign-out"), (self) => {
		self.contribute(Http, {
			routes: {
				[`POST ${SIGN_OUT_PATH}`]: {
					handler: async (_request, ctx) => {
						// Not public: Chord answered 401 to a request no authenticator recognized, so this one has a principal.
						const principal = ctx.principal as P4Principal;
						if (principal.kind !== "person" || principal.signIn === undefined) {
							throw forbidden("sign-in: only a signed-in person signs out");
						}
						// Only a principal this plugin's authenticator made carries its mark (`issuedHere`, sign-ins.ts).
						if (!issuedHere(principal)) {
							throw forbidden("sign-in: another authenticator's sign-in does not end here");
						}
						// `false`: a request just before ended it (both were authenticated first): ended all the same.
						await (await ctx.get(SignIns, {})).revoke(
							{ person: principal.person, signIn: principal.signIn },
							ctx,
						);
						return { kind: "json", value: null, status: 204 };
					},
				},
			},
		});
	});
}
