// The providers plugin's contract for worker facets (`@earendil-works/pi-roam/v1/worker/providers`, target §7, §19).
// Each model provider kind's request code, keyed by kind: a held model provider gets a provider only when its kind has
// an entry here, and the code loads at its first request. The session's image and classifier models (`TypedModels`),
// for another plugin's tools: listed and fetched for a call, then called through the harness's `Models`.

import type { Context, KindName, Provider, TableItem } from "@earendil-works/pi-roam/v1";
import type { ModelTypeMap } from "@earendil-works/pi-roam/v1/worker";
import type { ModelId, ProviderId, TypedModelType, TypedProviderRows } from "./contract.ts";
import { providersPlugin } from "./plugin.ts";

/** A model provider kind's request code: its kind's name and how to load pi-ai's provider that makes its requests. */
export type ModelProviderRequests = { readonly kind: KindName; load(): Promise<Provider> };

/** The request code by kind name: one entry per kind; the first by plugin name wins, a duplicate is reported. */
export const ModelProviderCode = providersPlugin.registry<
	readonly ModelProviderRequests[],
	ReadonlyMap<KindName, TableItem<ModelProviderRequests>>
>("code", { version: 1 });

/**
 * The image and classifier models the session's agents may use: `list` answers them by provider (`SessionModels.typed`,
 * filtered by `query` as the chat list is); `model` fetches one for a call, as pi-ai's model under its model provider's
 * id, what `Models.generateImages` and `Models.classify` of the harness take. `model` is refused for a provider not held
 * with Use, a model it doesn't offer, and one of another type (`pi.providers.not-offered`; another type's message says
 * which it is), and while the session's models are still loading (`pi.providers.loading`).
 */
export type TypedModelAccess = {
	list(type: TypedModelType, query: string | undefined, context: Context): Promise<TypedProviderRows[]>;
	model<T extends TypedModelType>(
		provider: ProviderId,
		model: ModelId,
		type: T,
		context: Context,
	): Promise<ModelTypeMap[T]>;
};

/** The session's image and classifier models (see `TypedModelAccess`); `undefined` until the providers part is up. */
export const TypedModels = providersPlugin.registry<TypedModelAccess, TypedModelAccess | undefined>("typed-models", {
	version: 1,
});
