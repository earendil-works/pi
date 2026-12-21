// Signing a page out (`SIGN_OUT_PATH`, target §10): a `POST` that ends the sign-in it is authenticated as.
// Over HTTP, not the page's link: ending the sign-in closes that link, so an answer sent over it would be lost. Only a
// sign-in this plugin's authenticator signed in ends here (`issuedHere`); another authenticator's is refused (403), so
// the page never reads as signed out a sign-in that goes on. A sign-in a request just before ended answers 204 too.
// On a request a relay with identities verified (`RelayedIdentities`) the answer names where the page leaves to
// (`{ leave }`, the relay's path): the relay's own sign-in (a cookie) would sign it in again on the next load.

import { contribute, type FacetHost, forbidden, type PiRoamPrincipal, SIGN_OUT_PATH } from "@earendil-works/pi-roam/v1";
import { Http } from "@earendil-works/pi-roam/v1/server";
import { baseRoutes } from "./base-routes.ts";
import { RelayedIdentities, SignIns } from "./contract.server.ts";
import { signInPlugin } from "./plugin.ts";
import { relayedOf } from "./relayed.ts";
import { issuedHere } from "./sign-ins.ts";

/** Serves the sign-out route on `host`. */
export function serveSignOut(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, signInPlugin.id("sign-out"), (self) => {
		const relays = self.registry(RelayedIdentities);
		self.contribute(Http, {
			// Under the old prefix too (`baseRoutes`).
			routes: baseRoutes({
				[`POST ${SIGN_OUT_PATH}`]: {
					handler: async (request, ctx) => {
						// Not public: Chord answered 401 to a request no authenticator recognized, so this one has a
						// principal.
						const principal = ctx.principal as PiRoamPrincipal;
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
						const relayed = relayedOf(relays.value, request);
						if (relayed.kind === "relayed") return { kind: "json", value: { leave: relayed.source.leave } };
						return { kind: "json", value: null, status: 204 };
					},
				},
			}),
		});
	});
}
