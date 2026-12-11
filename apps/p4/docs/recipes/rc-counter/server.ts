// The counter kind on the server: its store (one row per counter, keyed by the thing's id; it checks no caller, the
// things layer admits them) and what a counter is for one caller.
import { defineFacet, eq, int, method, obj, queries, query } from "@earendil-works/p4/v1";
import { thingServer } from "@earendil-works/p4/v1/server";
import { CounterId, CounterKind } from "./contract.ts";
import { counterPlugin } from "./plugin.ts";

/** Every counter's count, its named query and its writes. */
const CounterStore = counterPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		/** Counter `counter`'s row; none until it was first incremented. */
		counts: queries(obj({ count: int() }), { one: obj({ counter: CounterId }) }),
		/** Adds one to counter `counter`'s count. */
		increment: method(obj({ counter: CounterId })),
		/** Removes counter `counter`'s row. Safe to repeat. */
		clear: method(obj({ counter: CounterId })),
	},
});

/** One row per counter. */
const Counts = counterPlugin.table("counts", {
	version: 1,
	columns: { counter: CounterId, count: int() },
	key: ["counter"],
});

export default defineFacet((host) => {
	host.serve(CounterStore, (_params, self) => {
		const counts = self.table(Counts);
		return {
			counts: self.queries(
				counts,
				{ map: ({ count }) => ({ count }), reads: ["count"] },
				// The key.
				{ one: ({ counter }: { counter: CounterId }) => query(Counts).where((row) => eq(row.counter, counter)) },
			),
			increment: ({ counter }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(counts, { counter });
					if (row === undefined) tx.put(counts, { counter, count: 1 });
					else tx.update(counts, { counter }, { count: row.count + 1 });
					return null;
				}, ctx),
			clear: ({ counter }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(counts, { counter });
					return null;
				}, ctx),
		};
	});
	thingServer(host, CounterKind, {
		implement: ({ thing, self }) => {
			const store = self.get(CounterStore, {});
			return {
				count: () =>
					self.derive(
						[self.liveQuery(store.counts.one, { counter: thing }, { first: 1 })],
						([{ rows }]) => rows[0]?.count ?? 0,
					),
				increment: (ctx) => store.increment({ counter: thing }, ctx),
			};
		},
		/** Its row goes with it. The things layer may run this again: `clear` is safe to repeat. */
		deleted: async (thing, ctx) => {
			await (await ctx.get(CounterStore, {})).clear({ counter: thing }, ctx);
		},
	});
});
