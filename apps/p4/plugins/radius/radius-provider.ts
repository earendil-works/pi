// pi-ai's Radius provider on the server, for one object's life (`radiusProviderLoader`): the Pi's credential and
// Radius's models each build it once, at the gateway this Pi uses, instead of at every bearer read or catalog read.

import type { Provider } from "@earendil-works/p4/v1";
import { loadProvider } from "@earendil-works/p4/v1/server";
import { RADIUS_PROVIDER } from "./own.ts";

/**
 * pi-ai's Radius provider for one object's life (at the gateway this Pi uses): made at the first call and the same one
 * answered after it, so a request never builds it again; callers while it loads share the load, and a failed load is
 * forgotten, so the next call tries again.
 */
export function radiusProviderLoader(): () => Promise<Provider> {
	let loaded: Promise<Provider> | undefined;
	return () => {
		if (loaded === undefined) {
			// pi-ai has a Radius provider: the plugin is built on it.
			const loading = loadProvider(RADIUS_PROVIDER).then((provider) => provider!);
			loaded = loading;
			loading.catch(() => {
				if (loaded === loading) loaded = undefined;
			});
		}
		return loaded;
	};
}
