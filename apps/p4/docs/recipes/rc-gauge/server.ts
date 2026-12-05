// The gauge plugin on the server: the meter interface's owner, the manual meter, and the alarm.
import { defineFacet, forbidden } from "@earendil-works/p4/v1";
import { givesTo, thingInterface, thingServer } from "@earendil-works/p4/v1/server";
import { serveAlarm } from "./alarm.ts";
import { ManualMeter, MeterV1 } from "./contract.ts";
import { messages } from "./messages.ts";
import { GaugeStore, serveStore } from "./store.ts";

export default defineFacet((host) => {
	thingInterface(host, MeterV1); // one owner per interface: its history
	serveStore(host);
	serveAlarm(host);
	thingServer(host, ManualMeter, {
		implement: ({ thing, workspace, caller, self }) => {
			const store = self.get(GaugeStore, {});
			const gives = givesTo(self, workspace, caller); // the caller's answers here, live
			return {
				level: () =>
					self.derive(
						[self.liveQuery(store.levels.one, { meter: thing }, { first: 1 })],
						([{ rows }]) => rows[0]?.level ?? 0,
					),
				setLevel: ({ level }, ctx) => store.setLevel({ meter: thing, level }, ctx),
				// A method naming another thing checks the caller's answer there; its own thing needs no check.
				copyFrom: async ({ meter }, ctx) => {
					if (!(gives.value[meter]?.ticks.includes("read") ?? false)) {
						throw forbidden(`gauge: you may not read ${meter}`, { message: messages.message("mayNotRead") });
					}
					const [row] = (await store.levels.one.page({ meter }, 1, ctx)).items;
					return store.setLevel({ meter: thing, level: row?.level ?? 0 }, ctx);
				},
			};
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(GaugeStore, {})).clear({ meter: thing }, ctx);
		},
	});
});
