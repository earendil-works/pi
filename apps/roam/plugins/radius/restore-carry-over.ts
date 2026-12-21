// The Radius plugin's part of a restore's carry-over (`RestoreCarryOvers`, stage `sign-ins`): the Pi's Radius sign-in.
// Restoring from Radius needs the new Pi signed in first, and the restore replaces that sign-in with the old Pi's,
// whose credential the restored Pi can't read (its vault key stayed on the old machine): the restored Pi would be
// signed out of the account it was just restored from. So the new Pi's sign-in is carried, credential included (read
// again after the pull, which may have refreshed it, and held from refreshing again until the restart), and the
// restored Pi signs in with it (`adopt`: the carried pin with its credential, kept under the Radius thing restored with
// Pi, then verified as every bearer is), in place of whatever was restored, even a sign-in of the same account it can
// read (a restore may bring back a grant Radius revoked since); the same record (by its id) applied again changes
// nothing, even after a sign-out or another sign-in. The Radius machines need nothing: the sync lists them from the
// account once signed in, and makes each under its Radius server id, so the restored machines are the ones it finds.

import { contribute, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { RestoreCarryOvers, restoreCarryOver } from "@earendil-works/pi-roam/v1/server/backup";
import { CarriedSignIn, RadiusAccountSignIn } from "./account-sign-in.ts";
import { radiusPlugin } from "./plugin.ts";

/** Contributes the Radius sign-in's carry-over on `host`. */
export function contributeCarryOver(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, radiusPlugin.id("carry-over"), (self) => {
		const signIn = self.get(RadiusAccountSignIn, {});
		self.contribute(RestoreCarryOvers, [
			restoreCarryOver(CarriedSignIn, {
				name: radiusPlugin.id("sign-in"),
				stage: "sign-ins",
				exported: (ctx) => signIn.carried({}, ctx),
				// The restore's pull runs on this sign-in and may refresh it, rotating the exported refresh token away.
				refreshed: (ctx) => signIn.carriedHeld({}, ctx),
				apply: async (carried, ctx) => {
					await signIn.adopt(carried, ctx);
				},
			}),
		]);
	});
}
