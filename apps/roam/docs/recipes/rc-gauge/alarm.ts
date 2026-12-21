// A consumer of the interface: server code that holds any meter through `acme.gauge.meter`, never naming
// its kind.
import { bool, type FacetHost, method, obj, type PiRoamPrincipal, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { thingAs } from "@earendil-works/pi-roam/v1/server";
import { MeterId, MeterV1 } from "./contract.ts";
import { gaugePlugin } from "./plugin.ts";

/** Whether a meter reads above 90, as its caller sees it. */
export const GaugeAlarm = gaugePlugin.local("alarm", {
	version: 1,
	params: {},
	members: { high: method(obj({ workspace: WorkspaceId, meter: MeterId }), bool()) },
});

/** Serves `GaugeAlarm` on `host`. */
export function serveAlarm(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(GaugeAlarm, (_params, self) => {
		const asMeter = thingAs(self, MeterV1); // in the factory: the registries are its dependencies
		return {
			high: async ({ workspace, meter }, ctx) => {
				const held = await asMeter({ workspace, thing: meter }, ctx); // the real object, admitted by its kind
				try {
					return (held.level?.value ?? 0) > 90;
				} finally {
					held.release();
				}
			},
		};
	});
}
