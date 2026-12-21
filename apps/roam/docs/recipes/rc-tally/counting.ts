// One tally's counting, shared by every caller's object: the add and the event it fires after the add committed.
import { event, type FacetHost, int, method, obj, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { Counted, TallyId } from "./contract.ts";
import { tallyPlugin } from "./plugin.ts";
import { TallyStore } from "./store.ts";

/** Tally `tally`'s counting: `add` writes, then fires `counted` to every caller granted it. */
export const TallyCounting = tallyPlugin.local("counting", {
	version: 1,
	params: { tally: TallyId },
	members: {
		counted: event(Counted),
		add: method(obj({ by: int() }), int()),
	},
});

/** Serves `TallyCounting` on `host`. */
export function serveCounting(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(TallyCounting, ({ tally }, self) => {
		const store = self.get(TallyStore, {});
		const counted = self.events<{ count: number }>();
		return {
			counted,
			add: async ({ by }, ctx) => {
				const count = await store.add({ tally, by }, ctx);
				counted.emit({ count }); // after the write committed
				return count;
			},
		};
	});
}
