// The host bridge's page facet: starts the signed-in page's bridge (`signed-in.ts`) on load, stops it at a reload or a
// removal, and serves the host's link base (`LinkBase`, `contract.web.ts`). In a browser there is no host and no base.

import { contribute, defineFacet } from "@earendil-works/p4/v1";
import { LinkBase } from "./contract.web.ts";
import { hostBridgePlugin } from "./plugin.ts";
import { removeSafeAreas } from "./safe-areas.ts";
import { signedInBridge } from "./signed-in.ts";

export default defineFacet((host) => {
	// The one base given: the first contribution that is not `null`.
	host.serve(LinkBase, { compose: (table) => table.find((entry) => entry.value !== null)?.value ?? null });
	contribute(host, hostBridgePlugin.id("page"), (self) => {
		const linkBase = self.writable<string | null>(null);
		self.contribute(LinkBase, linkBase);
		self.open(
			async () => signedInBridge((base) => linkBase.set(base)),
			(bridge, reason) => {
				bridge?.stop();
				// Replaced (`reload`), the properties stay until the next code's `hello`, so the layout does not jump.
				if (reason.kind === "end") removeSafeAreas();
			},
		);
	});
});
