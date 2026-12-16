// A model provider's configuration now, on the server (`ProviderSetup`): its app-made configuration (the store's
// `configs` row, with its revision and the route it gives) or none. One value per provider for its account's
// composition, its kind's object and the checks a request is bound by; a change of its configuration is a new value,
// anything else (its row's status, its prompt cache) none.

import type { FacetHost, JsonValue, P4Principal } from "@earendil-works/p4/v1";
import { type EffectiveSetup, ModelProviderStore, ProviderSetup, type StoredConfig } from "./own.server.ts";
import { configRoute } from "./provider-config.ts";

/** No configuration: the provider's defaults. Never changed. */
export const NO_SETUP: EffectiveSetup = { kind: "none" };

/** Serves `ProviderSetup` on `host`. */
export function serveProviderSetup(host: FacetHost<P4Principal>): void {
	host.serve(ProviderSetup, ({ provider }, self) => {
		const store = self.get(ModelProviderStore, {});
		const config = self.liveQuery(store.configs.one, { provider }, { first: 1 });
		// The setup made for the configuration seen last: a value of the same row is the same setup.
		let last: { readonly of: StoredConfig; readonly setup: EffectiveSetup } | undefined;
		return {
			setup: self.derive([config], ([{ rows }]) => {
				const found = rows[0];
				if (found === undefined) return NO_SETUP as EffectiveSetup & JsonValue;
				if (last?.of.revision !== found.revision) {
					last = {
						of: found,
						setup: { kind: "app", config: found, revision: found.revision, route: configRoute(found) },
					};
				}
				// A query's rows are JSON (`unknown` in the configuration's schema).
				return last.setup as EffectiveSetup & JsonValue;
			}),
		};
	});
}
