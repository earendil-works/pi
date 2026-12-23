// The hooks probe's server facet: the bell, the probe's preference (`Flag`) and its Selection (`Places`). Each caller's
// binding counts its own rings; `ring` counts one more, fires `rang` with the count and answers it, or refuses with the
// probe's `tooLoud` message when asked to.
// roam-test: keeps state by thing (a bell's count; `src/api/v1/testing/kept-servers.ts`)

import { defineFacet, invalid } from "@earendil-works/pi-roam/v1";
import { serveSelections, thingServer } from "@earendil-works/pi-roam/v1/server";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
import { BellKind, Flag, messages, Places } from "./contract.ts";

export default defineFacet((host, facet) => {
	facet.contribute(Preferences, [Flag]);
	serveSelections(host, [Places]);
	thingServer(host, BellKind, {
		implement: ({ self }) => {
			const count = self.writable(0);
			const rang = self.events<{ n: number }>();
			return {
				rings: () => self.derive([count], ([n]) => n),
				rang: () => rang,
				ring: async ({ refuse }) => {
					if (refuse === true) {
						throw invalid("args", "hooks-probe: too loud", { message: messages.message("tooLoud") });
					}
					const n = count.value + 1;
					count.set(n);
					rang.emit({ n });
					return n;
				},
			};
		},
	});
});
