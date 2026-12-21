// `MyRadiusLink` on the server: whether the calling person is linked to Radius, for their profile. A person is linked
// when one of their identities is a Radius account at this Pi's gateway: a Radius user's (`rosterProvider`: the
// roster's sync, a sign-in through Radius) or the owner's through Radius (`RemoteOwnerSignIn`). The link goes to that
// account's settings at the gateway's Radius shell.

import { type FacetHost, forbidden, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { radiusGateway } from "@earendil-works/pi-roam/v1/server";
import { SignInFlow } from "@earendil-works/pi-roam/v1/server/sign-in";
import { shellOf } from "./gateway.ts";
import { MyRadiusLink, type RadiusLink } from "./own.ts";
import { RemoteOwnerSignIn, rosterProvider } from "./remote-identities.ts";

/** Serves `MyRadiusLink` on `host`. */
export function serveMyLink(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(MyRadiusLink, (_params, principal, self) => {
		if (principal.kind !== "person") throw forbidden("radius: `MyRadiusLink` is a person's own");
		const gateway = radiusGateway();
		const providers = new Set([rosterProvider(gateway), RemoteOwnerSignIn.name]);
		const shell = shellOf(gateway);
		const linked: RadiusLink = { kind: "linked", account: shell === undefined ? null : `${shell}${ACCOUNT}` };
		// A person's identities are few (one per way they signed in): read whole.
		const identities = self.list("identities", [
			[self.get(SignInFlow, {}).identities.ofPerson, { person: principal.person }],
		]);
		return {
			link: self.derive([identities.value], ([{ rows }]) =>
				rows.some(({ provider }) => providers.has(provider)) ? linked : NONE,
			),
		};
	});
}

/** The path of a Radius account's settings at its shell. */
const ACCOUNT = "/account";

/** Not linked. */
const NONE: RadiusLink = { kind: "none" };
