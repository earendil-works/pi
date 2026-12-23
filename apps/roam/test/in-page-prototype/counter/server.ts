// The counter kind on the server: its count, a value per counter that the base stores, versions and retires with the
// counter, and what a counter is for one caller (the things layer admits; nothing here checks a caller).
import { defineFacet, int } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { CounterKind } from "./contract.ts";
import { counterPlugin } from "./plugin.ts";

/** A counter's count: 0 until first incremented. */
const Count = counterPlugin.thingValue(CounterKind, "count", { version: 1, schema: int(), empty: 0 });

export default defineFacet((host) => {
	thingServer(host, CounterKind, {
		values: [Count],
		implement: ({ thing, self }) => {
			const count = Count.at(self, thing);
			return {
				count: () => count.value,
				increment: (ctx) => count.update((n) => n + 1, ctx),
			};
		},
	});
});
