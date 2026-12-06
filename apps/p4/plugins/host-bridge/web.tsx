// The host bridge plugin's web facet: the page's side of the bridge to the host that shows it (`page-bridge.ts`; the
// spec every host implements: ERNDL-1474), and the host's link base for the page's links (`LinkBase`,
// `contract.web.ts`). In a browser it does nothing, and there is no link base.

import { contribute, defineFacet } from "@earendil-works/p4/v1";
import { LinkBase } from "./contract.web.ts";
import { pageBridge } from "./page-bridge.ts";
import { hostBridgePlugin } from "./plugin.ts";
import { withdrawLayout } from "./safe-areas.ts";

export default defineFacet((host) => {
	host.serve(LinkBase, { compose: ([first]) => first?.value ?? null });
	contribute(host, hostBridgePlugin.id("page"), (self) => {
		const linkBase = self.writable<string | null>(null);
		self.contribute(LinkBase, linkBase);
		self.open(
			async () => pageBridge((base) => linkBase.set(base)),
			(bridge, reason) => {
				bridge?.stop();
				// The plugin removed (`end`); replaced (`reload`), the next code takes the layout over as it is.
				if (reason.kind === "end") withdrawLayout();
			},
		);
	});
});
