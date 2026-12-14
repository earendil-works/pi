// The providers plugin's contract for worker facets (`@earendil-works/p4/v1/worker/providers`, target §7, §19): each
// model provider kind's request code, keyed by kind (the interface owner's domain registry). The interface-wide part
// (`worker.ts`) gives a held model provider a provider only when its kind has an entry here, and loads the code at its
// first request.

import type { KindName, Provider, TableItem } from "@earendil-works/p4/v1";
import { providersPlugin } from "./plugin.ts";

/** A model provider kind's request code: its kind's name and how to load pi-ai's provider that makes its requests. */
export type ModelProviderRequests = { readonly kind: KindName; load(): Promise<Provider> };

/** The request code by kind name: one entry per kind; the first by plugin name wins, a duplicate is reported. */
export const ModelProviderCode = providersPlugin.registry<
	readonly ModelProviderRequests[],
	ReadonlyMap<KindName, TableItem<ModelProviderRequests>>
>("code", { version: 1 });
