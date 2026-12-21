// The gauge plugin on the server: the meter interface's owner, the manual meter, and the alarm.
import { defineFacet, forbidden, isChordError } from "@earendil-works/pi-roam/v1";
import { thingAs, thingInterface, thingServer } from "@earendil-works/pi-roam/v1/server";
import { serveAlarm } from "./alarm.ts";
import { ManualMeter, type MeterId, MeterV1 } from "./contract.ts";
import { messages } from "./messages.ts";
import { GaugeStore, serveStore } from "./store.ts";

export default defineFacet((host) => {
	thingInterface(host, MeterV1); // one owner per interface: its history
	serveStore(host);
	serveAlarm(host);
	thingServer(host, ManualMeter, {
		implement: ({ thing, workspace, self }) => {
			const store = self.get(GaugeStore, {});
			const asMeter = thingAs(self, MeterV1); // in the factory: the registries are its dependencies
			return {
				level: () =>
					self.derive(
						[self.liveQuery(store.levels.one, { meter: thing }, { first: 1 })],
						([{ rows }]) => rows[0]?.level ?? 0,
					),
				setLevel: ({ level }, ctx) => store.setLevel({ meter: thing, level }, ctx),
				// A method naming another thing holds it as the caller (`ctx`), through the interface: its own kind admits
				// them and serves its level, whatever kind it is. Its own thing needs no check.
				copyFrom: async ({ meter }, ctx) => {
					const other = await asMeter({ workspace, thing: meter }, ctx).catch((error: unknown) => {
						throw isChordError(error, "forbidden") ? mayNotRead(meter) : error;
					});
					try {
						const level = other.level?.value; // undefined without Read there
						if (level === undefined) throw mayNotRead(meter);
						return await store.setLevel({ meter: thing, level }, ctx);
					} finally {
						other.release();
					}
				},
			};
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(GaugeStore, {})).clear({ meter: thing }, ctx);
		},
	});
});

/** The refusal of a meter the caller may not read: English for logs and agents, a message for people. */
function mayNotRead(meter: MeterId) {
	return forbidden(`gauge: you may not read ${meter}`, { message: messages.message("mayNotRead") });
}
