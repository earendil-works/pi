// The Radius plugin's part of a restore's carry-over (`RestoreCarryOvers`, stage `sign-ins`): the Pi's Radius sign-in.
// Restoring from Radius needs the new Pi signed in first, and the restore replaces that sign-in with the old Pi's, whose
// credential the restored Pi can't read (its vault key stayed on the old machine): the restored Pi would be signed out
// of the account it was just restored from. So the new Pi's sign-in is carried, credential included, and the restored Pi
// signs in with it as the commands' sign-in does (its credential checked, kept under the Radius thing restored with
// Pi), in place of whatever was restored; a Pi signed in with that credential already is left as it is. The Radius
// machines need nothing: the sync lists them from the account once signed in, and makes each under its Radius server
// id, so the restored machines are the ones it finds.

import {
	checkValue,
	contribute,
	type FacetHost,
	invalid,
	type JsonValue,
	type P4Principal,
} from "@earendil-works/p4/v1";
import { RestoreCarryOvers } from "@earendil-works/p4/v1/server/backup";
import { CarriedSignIn, RadiusAccountSignIn } from "./account-sign-in.ts";
import { radiusPlugin } from "./plugin.ts";

/** Contributes the Radius sign-in's carry-over on `host`. */
export function contributeCarryOver(host: FacetHost<P4Principal>): void {
	contribute(host, radiusPlugin.id("carry-over"), (self) => {
		const signIn = self.get(RadiusAccountSignIn, {});
		self.contribute(RestoreCarryOvers, [
			{
				name: radiusPlugin.id("sign-in"),
				stage: "sign-ins",
				// The credential was read back from JSON in the vault: the whole record is JSON.
				exported: async (ctx) => (await signIn.carried({}, ctx)) as JsonValue,
				apply: async (record, ctx) => {
					// A record this plugin exported, read back from a file (a trust boundary).
					if (checkValue(CarriedSignIn, record) !== undefined) {
						throw invalid("args", "radius: the carried sign-in is not one this plugin exported");
					}
					await signIn.adopt(record as CarriedSignIn, ctx);
				},
			},
		]);
	});
}
