// Signing a page out (`SIGN_OUT_PATH`, target §10): a `POST` authenticated as every route that needs a principal is
// (a bearer token, Chord's 401 for none or an ended one), which ends the sign-in it is authenticated as and answers
// `null`. Over HTTP, not the page's link: ending the sign-in closes that link, so an answer sent over it would be lost.

import { contribute, type FacetHost, forbidden, type P4Principal, SIGN_OUT_PATH } from "@earendil-works/p4/v1";
import { Http } from "@earendil-works/p4/v1/server";
import { SignIns } from "./contract.server.ts";

/** Serves the sign-out route on `host`. */
export function serveSignOut(host: FacetHost<P4Principal>): void {
	contribute(host, "sign-in.sign-out", (self) => {
		self.contribute(Http, {
			routes: {
				[`POST ${SIGN_OUT_PATH}`]: {
					handler: async (_request, ctx) => {
						// Not public: Chord answered 401 to a request no authenticator recognized, so this one has a principal.
						const principal = ctx.principal as P4Principal;
						if (principal.kind !== "person" || principal.signIn === undefined) {
							throw forbidden("sign-in: only a signed-in person signs out");
						}
						await (await ctx.get(SignIns, {})).revoke({ person: principal.id, id: principal.signIn }, ctx);
						return { kind: "json", value: null };
					},
				},
			},
		});
	});
}
