// What the agents show the people viewing their session (target §6, "Looking around"; `ShownThings`), on its worker:
// one local object (`Shows`) the things tools' `open` emits each shown thing on, after its checks (and a tool opening a
// side entry, a terminal, emits it with `showPart`), and `ShownThings`,
// which every page showing the session holds, re-exposing that event. Nothing is kept: an event reaches the holders
// bound when it is emitted.

import { event, type FacetHost, method, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { admitBySessionAccess } from "@earendil-works/pi-roam/v1/worker";
import { ShownPart, ShownThing, ShownThings } from "./contract.ts";
import { harnessPlugin } from "./plugin.ts";

/** The worker's one emitter of shown things: `show` emits `shown` to every holder of `ShownThings`. */
export const Shows = harnessPlugin.local("shows", {
	// 2: `shownPart` and `showPart`, a side entry opened.
	version: 2,
	params: {},
	members: {
		shown: event(ShownThing),
		show: method(ShownThing),
		shownPart: event(ShownPart),
		showPart: method(ShownPart),
	},
});

/** Serves `Shows` and `ShownThings` on `host`. */
export function serveShownThings(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Shows, (_params, self) => {
		const shown = self.events<ShownThing>();
		const shownPart = self.events<ShownPart>();
		return {
			shown,
			show: async (thing) => {
				shown.emit(thing);
				return null;
			},
			shownPart,
			showPart: async (part) => {
				shownPart.emit(part);
				return null;
			},
		};
	});
	host.serve(
		ShownThings,
		(_params, _principal, _admitted, self) => {
			const shows = self.get(Shows, {});
			return { shown: () => shows.shown, shownPart: () => shows.shownPart };
		},
		{ admit: admitBySessionAccess(ShownThings) },
	);
}
