// The Radius plugin's `PiRelay` (`PiRelays`): which Pi a Radius server id names for this Pi's sign-in, for the desktop
// apps' `pi-look-up`. A Pi's id at Radius is its server id, a UUID (the Pi makes its own, `remote.ts`). The relay knows
// the Pis the sign-in's listing has, the owner's own and those shared with the owner, in any organization; listed
// twice, the first wins (the owner's own come first). An id the listing doesn't have (also while Radius offers the
// account no Pi) is not known here: another relay may know it. Where Radius can't be asked, any UUID may be its own:
// signed out the answer is `signedOut`, and while the listing can't be read (unreachable, failing, an answer of another
// shape) `unreachable`.

import { type Context, checkValue, contribute, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { PiRelays } from "@earendil-works/pi-roam/v1/server";
import { RadiusAccountSignIn } from "./account-sign-in.ts";
import { RadiusAccess, type RadiusAccessValue } from "./contract.server.ts";
import { RadiusServerId } from "./contract.ts";
import { radiusPlugin } from "./plugin.ts";
import { listPis, type PiListing, signedInAs } from "./radius-api.ts";

/** Contributes the Radius plugin's `PiRelay` on `host`. */
export function servePiRelay(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, radiusPlugin.id("pi-relay"), (self) => {
		const signIn = self.get(RadiusAccountSignIn, {});
		const access = self.registry(RadiusAccess);
		self.contribute(PiRelays, {
			lookUp: async (pi, context) => {
				if (checkValue(RadiusServerId, pi) !== undefined) return undefined;
				const relay = radiusPlugin.name;
				const signedIn = signedInAs(signIn.account.value, access.value);
				if (signedIn === undefined) return { kind: "signedOut", relay };
				const listing = await listingOf(signedIn.access, context);
				if (listing === undefined) return { kind: "unreachable", relay };
				const listed = listing.kind === "pis" ? listing.pis.find(({ server }) => server === pi) : undefined;
				if (listed === undefined) return undefined;
				// As `radius-pis` names it (a Pi of the owner's own lists no organization: the sign-in's): the apps key
				// their windows on these.
				const organization = listed.organization?.id ?? signedIn.access.organization;
				return { kind: "pi", relay, pi: { gateway: signedIn.access.gateway, organization, server: pi } };
			},
		});
	});
}

/**
 * The sign-in's listing of Pis, `undefined` when Radius could not be asked: unreachable, or answering a failure or an
 * answer of another shape. A cancelled ask stays cancelled.
 */
async function listingOf(access: RadiusAccessValue, context: Context): Promise<PiListing | undefined> {
	try {
		return await listPis(access, context);
	} catch (error) {
		if (context.abortSignal?.aborted) throw error;
		return undefined;
	}
}
