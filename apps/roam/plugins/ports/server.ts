// The ports plugin on the server.

import { defineFacet, keyedEntries } from "@earendil-works/pi-roam/v1";
import { ForwardCarriers } from "./contract.server.ts";
import { serveForwardsOn } from "./forwards-on.ts";
import { servePortsKind } from "./ports-kind.ts";

export default defineFacet((host) => {
	host.serve(ForwardCarriers, {
		compose: (table, { report }) =>
			keyedEntries(
				table,
				(carriers) => Object.fromEntries(carriers.map((carrier) => [carrier.kind, carrier])),
				report,
			),
	});
	servePortsKind(host);
	serveForwardsOn(host);
});
