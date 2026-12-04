// The roam-tabs store on the server (`SetupStore`): each session's setup once someone configured it, keyed by the
// session's id, and its one write. Server code of this plugin only: it checks no caller (`TabsSetup` admits them).

import {
	defineTable,
	eq,
	type FacetHost,
	local,
	method,
	nul,
	obj,
	type P4Principal,
	queries,
	query,
	type Static,
	str,
	union,
} from "@earendil-works/p4/v1";
import { SessionUse } from "./contract.ts";

/** A configured session's setup as stored: what it is, and whom it reports to (`null`: nobody). */
export const StoredSetup = obj({ use: SessionUse, reportTo: union([str(), nul()]) });

/** A configured session's setup as stored (see `StoredSetup`). */
export type StoredSetup = Static<typeof StoredSetup>;

/** The sessions' setups, once per server. */
export const SetupStore = local("roam-tabs.store", {
	version: 1,
	params: {},
	members: {
		/** Session `session`'s setup; none until someone configured it. */
		setups: queries(StoredSetup, { of: obj({ session: str() }) }),
		/** Writes session `session`'s setup whole: configured from now on. */
		put: method(obj({ session: str(), use: SessionUse, reportTo: union([str(), nul()]) })),
	},
});

/** One row per configured session; `reportTo` is `""` for nobody. */
const Setups = defineTable("roam-tabs.setups", {
	version: 1,
	columns: { session: str(), use: str(), reportTo: str() },
	key: ["session"],
});

/** Serves `SetupStore` on `host`. */
export function serveStore(host: FacetHost<P4Principal>): void {
	host.serve(SetupStore, (_params, self) => {
		const rows = self.table(Setups);
		return {
			setups: self.queries(
				rows,
				{
					// The column holds what `put` wrote: a `SessionUse`.
					map: ({ use, reportTo }) => ({ use: use as SessionUse, reportTo: reportTo === "" ? null : reportTo }),
					reads: ["use", "reportTo"],
				},
				{
					// The key.
					of: ({ session }: { session: string }) => query(Setups).where((row) => eq(row.session, session)),
				},
			),
			put: ({ session, use, reportTo }, ctx) =>
				self.tx(async (tx) => {
					tx.put(rows, { session, use, reportTo: reportTo ?? "" });
					return null;
				}, ctx),
		};
	});
}
