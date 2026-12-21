// The harness probe's store: one row per counter, keyed by the thing's id: its value and who counted last. Server code
// of this plugin only: it checks no caller (the things layer admits them).

import {
	Caller,
	eq,
	type FacetHost,
	int,
	json,
	method,
	nul,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	union,
} from "@earendil-works/pi-roam/v1";
import { CounterId } from "./contract.ts";
import { harnessProbePlugin } from "./plugin.ts";

/** Who counted a counter last (`null`: nobody). */
const LastBy = union([Caller, nul()]);

/** Every counter's row, its named query, and the add. */
export const CounterStore = harnessProbePlugin.local("store", {
	version: 1,
	params: {},
	members: {
		/** Counter `counter`'s row; none while nothing was counted. */
		rows: queries(obj({ value: int(), lastBy: LastBy }), { one: obj({ counter: CounterId }) }),
		/** Adds `by` to the value as `caller`; answers the new value. */
		add: method(obj({ counter: CounterId, by: int(), caller: Caller }), int()),
	},
});

/** One row per counter. */
const Rows = harnessProbePlugin.table("rows", {
	version: 1,
	columns: { counter: CounterId, value: int(), lastBy: json(LastBy, { version: 1 }) },
	key: ["counter"],
});

/** Serves `CounterStore` on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(CounterStore, (_params, self) => {
		const rows = self.table(Rows);
		return {
			rows: self.queries(
				rows,
				{ map: ({ value, lastBy }) => ({ value, lastBy }), reads: ["value", "lastBy"] },
				{ one: ({ counter }: { counter: CounterId }) => query(Rows).where((row) => eq(row.counter, counter)) },
			),
			add: ({ counter, by, caller }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(rows, { counter });
					const value = (row?.value ?? 0) + by;
					if (row === undefined) tx.put(rows, { counter, value, lastBy: caller });
					else tx.update(rows, { counter }, { value, lastBy: caller });
					return value;
				}, ctx),
		};
	});
}
