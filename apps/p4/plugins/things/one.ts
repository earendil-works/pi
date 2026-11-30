// `OneThing`: a kind's one thing (its `one`, target §3) for server code of any plugin, live: the thing its plugin
// made of the kind, as the store's named query by maker finds it. The store makes it (in Pi, at its start and again
// at once whenever it is deleted); this object only follows what is on disk.

import type { FacetHost, P4Principal } from "@earendil-works/p4/v1";
import { OneThing, ThingKinds, ThingsStore } from "./contract.server.ts";
import { sourceKey } from "./contract.ts";

/**
 * Serves `OneThing` on `host`: the id of the thing the kind's plugin made of it (`""` while none exists, and for a kind
 * that asks for none).
 */
export function serveOne(host: FacetHost<P4Principal>): void {
	host.serve(OneThing, ({ kind }, self) => {
		const kinds = self.registry(ThingKinds);
		const store = self.get(ThingsStore, {});
		// The plugin that serves the kind: its source key, the maker the query searches for.
		const maker = self.derive([kinds], ([table]) => ({
			sourceKey: sourceKey({ kind: "plugin", plugin: table.get(kind)?.plugin ?? "" }),
			kind,
		}));
		const made = self.liveQuery(store.things.ofMaker, maker, { first: 1 });
		// Only a kind that asks for a seeded thing has one: another thing its plugin made is no `OneThing`.
		return {
			thing: self.derive([kinds, made], ([table, page]) =>
				table.get(kind)?.value.one === undefined ? "" : (page.rows[0]?.thing ?? ""),
			),
		};
	});
}
