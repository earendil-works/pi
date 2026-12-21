// The chat APIs a pi-ai provider streams (`apisOf`), made once per loaded provider: what a built-in kind's custom model
// may use (the keeper's and the store's checks) and which request code a model's API goes through (the worker).

import type { Api, Provider } from "@earendil-works/pi-roam/v1";

/** Each loaded provider's APIs (`apisOf`). */
const APIS = new WeakMap<Provider, ReadonlySet<Api>>();

/** The chat APIs pi-ai's provider `pi` streams (those it says, and its models'), made once per loaded provider. */
export function apisOf(pi: Provider): ReadonlySet<Api> {
	let apis = APIS.get(pi);
	if (apis === undefined) {
		apis = new Set([...(pi.chatApis ?? []), ...pi.getModels().map((model) => model.api)]);
		APIS.set(pi, apis);
	}
	return apis;
}
