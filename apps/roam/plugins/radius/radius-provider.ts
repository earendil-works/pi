// pi-ai's Radius provider on the server, at the gateway this Pi uses: one made now (`loadRadius`), and one for an
// object's life (`radiusProviderLoader`), which the Pi's credential builds once instead of at every bearer read.

import type { Provider } from "@earendil-works/pi-roam/v1";
import { loadProvider } from "@earendil-works/pi-roam/v1/server";
import { RADIUS_PROVIDER } from "./own.ts";

/** A new pi-ai Radius provider at the gateway this Pi uses; throws when pi-ai has none or the gateway is wrong. */
export async function loadRadius(): Promise<Provider> {
	const provider = await loadProvider(RADIUS_PROVIDER);
	if (provider === undefined) throw new Error("radius: pi-ai has no Radius provider");
	return provider;
}

/**
 * pi-ai's Radius provider for one object's life (at the gateway this Pi uses): made at the first call and the same one
 * answered after it, so a request never builds it again; callers while it loads share the load, and a failed load is
 * forgotten, so the next call tries again.
 */
export function radiusProviderLoader(): () => Promise<Provider> {
	let loaded: Promise<Provider> | undefined;
	return () => {
		if (loaded === undefined) {
			const loading = loadRadius();
			loaded = loading;
			loading.catch(() => {
				if (loaded === loading) loaded = undefined;
			});
		}
		return loaded;
	};
}
