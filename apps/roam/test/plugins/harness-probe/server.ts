// The harness probe on the server: its store, and what a counter is for one caller (its value and last counter for
// Read, the add for Count, written as that caller).

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { CounterKind } from "./contract.ts";
import { CounterStore, serveStore } from "./store.ts";

export default defineFacet((host) => {
	serveStore(host);
	thingServer(host, CounterKind, {
		implement: ({ thing, caller, self }) => {
			const store = self.get(CounterStore, {});
			// Builders: each runs only for a caller granted the member (Read gives both).
			const row = () => self.liveQuery(store.rows.one, { counter: thing }, { first: 1 });
			return {
				value: () => self.derive([row()], ([{ rows }]) => rows[0]?.value ?? 0),
				lastBy: () => self.derive([row()], ([{ rows }]) => rows[0]?.lastBy ?? null),
				add: ({ by }, ctx) => store.add({ counter: thing, by, caller }, ctx),
			};
		},
	});
});
