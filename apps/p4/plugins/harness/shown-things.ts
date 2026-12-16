// What the agents show the people viewing their session (target §6, "Looking around"; `ShownThings`), on its worker:
// one local object (`Shows`) the things tools' `open` emits each shown thing on, after its checks, and `ShownThings`,
// which every page showing the session holds, re-exposing that event. Nothing is kept: an event reaches the holders
// bound when it is emitted.

import { event, type FacetHost, method, type P4Principal } from "@earendil-works/p4/v1";
import { admitBySessionAccess } from "@earendil-works/p4/v1/worker";
import { ShownThing, ShownThings } from "./contract.ts";
import { harnessPlugin } from "./plugin.ts";

/** The worker's one emitter of shown things: `show` emits `shown` to every holder of `ShownThings`. */
export const Shows = harnessPlugin.local("shows", {
	version: 1,
	params: {},
	members: { shown: event(ShownThing), show: method(ShownThing) },
});

/** Serves `Shows` and `ShownThings` on `host`. */
export function serveShownThings(host: FacetHost<P4Principal>): void {
	host.serve(Shows, (_params, self) => {
		const shown = self.events<ShownThing>();
		return {
			shown,
			show: async (thing) => {
				shown.emit(thing);
				return null;
			},
		};
	});
	host.serve(
		ShownThings,
		(_params, _principal, _admitted, self) => {
			const shows = self.get(Shows, {});
			return { shown: () => shows.shown };
		},
		{ admit: admitBySessionAccess(ShownThings) },
	);
}
