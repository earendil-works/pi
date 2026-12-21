// The walk's server facet: the provider kind served (no data of its own) and the gate, whose state is one row of a
// store of its own (`GateStore`), so every holder of `WalkGate` (the worker's script, the test) reads the same.

import { bool, defineFacet, eq, int, method, obj, queries, query, str } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { WalkGate, WalkProvider } from "./contract.ts";
import { walkPlugin } from "./plugin.ts";

/** The gate's one row. */
const Gate = walkPlugin.table("gate", {
	version: 1,
	columns: { gate: str(), entered: int(), opened: int() },
	key: ["gate"],
});

/** The gate's state and its writes. */
const GateStore = walkPlugin.local("gate-store", {
	version: 1,
	params: {},
	members: {
		gates: queries(obj({ entered: bool(), opened: bool() }), { one: obj({}) }),
		set: method(obj({ entered: bool(), opened: bool() })),
	},
});

export default defineFacet((host) => {
	thingServer(host, WalkProvider, { implement: () => ({}) });
	host.serve(GateStore, (_params, self) => {
		const table = self.table(Gate);
		return {
			gates: self.queries(
				table,
				{ map: ({ entered, opened }) => ({ entered: entered === 1, opened: opened === 1 }) },
				{ one: (_args: Record<never, never>) => query(Gate).where((g) => eq(g.gate, "gate")) },
			),
			set: ({ entered, opened }, ctx) =>
				self.tx(async (tx) => {
					tx.put(table, { gate: "gate", entered: entered ? 1 : 0, opened: opened ? 1 : 0 });
					return null;
				}, ctx),
		};
	});
	host.serve(WalkGate, (_params, _principal, self) => {
		const store = self.get(GateStore, {});
		const row = self.liveQuery(store.gates.one, {}, { first: 1 });
		const now = () => row.value.rows[0] ?? { entered: false, opened: false };
		return {
			entered: self.derive([row], ([{ rows }]) => rows[0]?.entered === true),
			opened: self.derive([row], ([{ rows }]) => rows[0]?.opened === true),
			enter: (ctx) => store.set({ ...now(), entered: true }, ctx),
			open: (ctx) => store.set({ ...now(), opened: true }, ctx),
		};
	});
});
