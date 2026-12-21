// Owners' key values on the server (`ProviderKeys`): a provider's key or one of its headers set to a "$NAME" or
// "!command" value, and the owner's own values read back for the form. The only way a parsed value comes in from the
// app (a key typed is a sign-in's, a header typed a plain one); the store checks the rest at its commit (a key value,
// the configuration still at the revision given). Owners only: admitted by the owner flag, live.

import type { FacetHost, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { admitOwner } from "@earendil-works/pi-roam/v1/server";
import { ModelProviderStore } from "./own.server.ts";
import { ProviderKeys } from "./own.ts";

/** Serves `ProviderKeys` on `host`. */
export function serveProviderKeys(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		ProviderKeys,
		(_params, _principal, _admitted, self) => {
			const store = self.get(ModelProviderStore, {});
			return {
				setKey: async ({ provider, value, revision }, ctx) => {
					const config = await store.setKeyValue({ provider, keyValue: value, revision }, ctx);
					return { revision: config.revision };
				},
				setHeader: async ({ provider, name, value, revision }, ctx) => {
					const config = await store.setHeaderValue({ provider, name, value, revision }, ctx);
					return { revision: config.revision };
				},
				values: ({ provider }, ctx) => store.ownerValues({ provider }, ctx),
			};
		},
		{ admit: admitOwner },
	);
}
