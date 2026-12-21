// The tally store: one row per tally, keyed by the thing's id (its name and links are the things layer's). Server code
// of this plugin only: it checks no caller (the things layer admits them).
import { eq, type FacetHost, int, method, obj, type PiRoamPrincipal, queries, query } from "@earendil-works/pi-roam/v1";
import { TallyId } from "./contract.ts";
import { tallyPlugin } from "./plugin.ts";

/** Every tally's count and goal, its named query and every write. */
export const TallyStore = tallyPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		/** Tally `tally`'s row; none while nothing was counted or set. */
		rows: queries(obj({ count: int(), goal: int() }), { one: obj({ tally: TallyId }) }),
		/** Adds `by` to the count; answers the new count. */
		add: method(obj({ tally: TallyId, by: int() }), int()),
		/** Sets the goal. */
		setGoal: method(obj({ tally: TallyId, goal: int() })),
		/** Removes a tally's row. Safe to repeat. */
		clear: method(obj({ tally: TallyId })),
	},
});

/** One row per tally. */
const Rows = tallyPlugin.table("rows", {
	version: 1,
	columns: { tally: TallyId, count: int(), goal: int() },
	key: ["tally"],
});

/** Serves `TallyStore` on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(TallyStore, (_params, self) => {
		const rows = self.table(Rows);
		return {
			rows: self.queries(
				rows,
				{ map: ({ count, goal }) => ({ count, goal }), reads: ["count", "goal"] },
				// The key: typed by its column, so only a TallyId passes (keys and conditions are checked by brand).
				{ one: ({ tally }: { tally: TallyId }) => query(Rows).where((row) => eq(row.tally, tally)) },
			),
			add: ({ tally, by }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(rows, { tally });
					const count = (row?.count ?? 0) + by;
					if (row === undefined) tx.put(rows, { tally, count, goal: 0 });
					else tx.update(rows, { tally }, { count });
					return count;
				}, ctx),
			setGoal: ({ tally, goal }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(rows, { tally });
					if (row === undefined) tx.put(rows, { tally, count: 0, goal });
					else tx.update(rows, { tally }, { goal });
					return null;
				}, ctx),
			clear: ({ tally }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(rows, { tally });
					return null;
				}, ctx),
		};
	});
}
