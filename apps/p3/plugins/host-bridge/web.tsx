// The host bridge plugin's web facet: the page's side of the bridge to the host that shows it (`page-bridge.ts`; the
// spec every host implements: ERNDL-1474). In a browser it does nothing.

import { contribute, defineFacet } from "@earendil-works/p3/v1";
import { pageBridge } from "./page-bridge.ts";
import { withdrawLayout } from "./safe-areas.ts";

export default defineFacet((host) => {
	contribute(host, "host-bridge.page", (self) => {
		self.open(
			async () => pageBridge(),
			(bridge, reason) => {
				bridge?.stop();
				// The plugin removed (`end`); replaced (`reload`), the next code takes the layout over as it is.
				if (reason.kind === "end") withdrawLayout();
			},
		);
	});
});
