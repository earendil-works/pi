// The providers plugin's contract for worker facets (`@earendil-works/p4/v1/worker/providers`, target §7, §19).
// Each model provider kind's request code, keyed by kind: a held model provider gets a provider only when its kind has
// an entry here, and the code loads at its first request.

import type { KindName, Provider, TableItem } from "@earendil-works/p4/v1";
import { providersPlugin } from "./plugin.ts";

/** A model provider kind's request code: its kind's name and how to load pi-ai's provider that makes its requests. */
export type ModelProviderRequests = { readonly kind: KindName; load(): Promise<Provider> };

/** The request code by kind name: one entry per kind; the first by plugin name wins, a duplicate is reported. */
export const ModelProviderCode = providersPlugin.registry<
	readonly ModelProviderRequests[],
	ReadonlyMap<KindName, TableItem<ModelProviderRequests>>
>("code", { version: 1 });
