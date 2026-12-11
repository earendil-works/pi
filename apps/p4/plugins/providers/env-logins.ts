// The logins following an environment variable, for other plugins' server code (`EnvLogins`): the variables they
// follow, a variable's new value and the variables not followed now, all answered by the model providers' store, which
// owns the rows and keys and keeps which variables are not followed for its logins' `source`.

import type { FacetHost, P4Principal } from "@earendil-works/p4/v1";
import { EnvLogins } from "./contract.server.ts";
import { ModelProviderStore } from "./own.server.ts";

/** Serves `EnvLogins` on `host`, over the model providers' store. */
export function serveEnvLogins(host: FacetHost<P4Principal>): void {
	host.serve(
		EnvLogins,
		(_params, self) => {
			const store = self.get(ModelProviderStore, {});
			return {
				variables: (args, ctx) => store.variables(args, ctx),
				keyChanged: (args, ctx) => store.keyChanged(args, ctx),
				notFollowed: (args, ctx) => store.setNotFollowed(args, ctx),
			};
		},
		// Its arguments hold keys.
		{ untraced: true },
	);
}
